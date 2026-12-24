// Var olan görseli düzenleme: boyanan bölgeyi değiştirme ve büyütme. ComfyUI'nin kendi parçalarıyla kurulur, eklenti gerekmez.
const LANCZOS = { upscale_method: 'lanczos', crop: 'disabled' };
const snap = (n) => Math.max(64, Math.round(n / 8) * 8);

/** Yüklü parçalar ve büyütme modelleri; eski ComfyUI'lerde bazıları olmayabilir. */
export async function comfyParts(baseUrl, signal) {
  const get = (name) => fetch(`${baseUrl}/object_info/${name}`, { signal }).then((r) => r.json()).then((d) => d[name], () => null);
  const [soft, loader] = await Promise.all([get('DifferentialDiffusion'), get('UpscaleModelLoader')]);
  const field = loader?.input?.required?.model_name || [];
  const models = Array.isArray(field[0]) ? field[0] : field[1]?.options || [];
  return { soft: Boolean(soft), upscaleModel: models.find((m) => /ultrasharp|real.?esrgan|remacri|nmkd/i.test(m)) || models[0] || '' };
}

const whole = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v)) || 0));

/**
 * Yalnızca boyanan yerin çevresi kırpılıp modelin rahat çalıştığı boyutta çizilir, sonra yerine yapıştırılır:
 * büyük görselde de ayrıntı kaybolmaz, boyanmayan yerler olduğu gibi kalır.
 */
export function inpaintGraph(workflow, { image, mask, size, region, denoise, soft }) {
  const w = whole(size?.width, 64, 16384);
  const h = whole(size?.height, 64, 16384);
  const x = whole(region?.x, 0, w - 8);
  const y = whole(region?.y, 0, h - 8);
  const rw = whole(region?.width, 8, w - x);
  const rh = whole(region?.height, 8, h - y);
  const scale = Math.sqrt((1024 * 1024) / (rw * rh));
  const width = snap(rw * scale);
  const height = snap(rh * scale);
  const model = workflow['3'].inputs.model;
  Object.assign(workflow, {
    20: { class_type: 'LoadImage', inputs: { image } },
    21: { class_type: 'LoadImage', inputs: { image: mask } },
    22: { class_type: 'ImageScale', inputs: { image: ['21', 0], upscale_method: 'bilinear', crop: 'disabled', width: w, height: h } },
    23: { class_type: 'ImageBlur', inputs: { image: ['22', 0], blur_radius: whole(Math.min(rw, rh) / 50, 2, 24), sigma: 8 } },
    24: { class_type: 'ImageCrop', inputs: { image: ['23', 0], x, y, width: rw, height: rh } },
    25: { class_type: 'ImageToMask', inputs: { image: ['24', 0], channel: 'red' } },
    26: { class_type: 'ImageScale', inputs: { image: ['24', 0], upscale_method: 'bilinear', crop: 'disabled', width, height } },
    27: { class_type: 'ImageToMask', inputs: { image: ['26', 0], channel: 'red' } },
    28: { class_type: 'ImageCrop', inputs: { image: ['20', 0], x, y, width: rw, height: rh } },
    29: { class_type: 'ImageScale', inputs: { image: ['28', 0], ...LANCZOS, width, height } },
    30: { class_type: 'VAEEncode', inputs: { pixels: ['29', 0], vae: ['4', 2] } },
    31: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['30', 0], mask: ['27', 0] } },
    32: { class_type: 'ImageScale', inputs: { image: ['8', 0], ...LANCZOS, width: rw, height: rh } },
    33: { class_type: 'ImageCompositeMasked', inputs: { destination: ['20', 0], source: ['32', 0], x, y, resize_source: false, mask: ['25', 0] } }
  });
  if (soft) {
    workflow['34'] = { class_type: 'DifferentialDiffusion', inputs: { model } };
    workflow['3'].inputs.model = ['34', 0];
  }
  Object.assign(workflow['3'].inputs, { denoise, latent_image: ['31', 0] });
  workflow['9'].inputs.images = ['33', 0];
  return { width: w, height: h };
}

const REFINE_MAX = 4.4e6; // bundan büyüğünü yeniden çizmek 8 GB ekran kartına sığmaz

/** Büyütme modeli varsa o; yoksa görsel büyütülüp ayrıntıları seçili modelle hafifçe yeniden çizilir. */
export function upscaleGraph(workflow, { image, size, factor, upscaleModel }) {
  const width = snap(whole(size?.width, 64, 16384) * factor);
  const height = snap(whole(size?.height, 64, 16384) * factor);
  workflow['20'] = { class_type: 'LoadImage', inputs: { image } };
  if (upscaleModel) {
    workflow['21'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: upscaleModel } };
    workflow['22'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['21', 0], image: ['20', 0] } };
  }
  workflow['23'] = { class_type: 'ImageScale', inputs: { image: [upscaleModel ? '22' : '20', 0], ...LANCZOS, width, height } };
  const refine = !upscaleModel && width * height <= REFINE_MAX;
  if (refine) {
    const tile = { tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 };
    workflow['24'] = { class_type: 'VAEEncodeTiled', inputs: { pixels: ['23', 0], vae: ['4', 2], ...tile } };
    workflow['8'] = { class_type: 'VAEDecodeTiled', inputs: { samples: ['3', 0], vae: ['4', 2], ...tile } };
    Object.assign(workflow['3'].inputs, { denoise: 0.3, latent_image: ['24', 0] });
  } else {
    for (const id of Object.keys(workflow)) if (!['9', '20', '21', '22', '23'].includes(id)) delete workflow[id];
    workflow['9'].inputs.images = ['23', 0];
  }
  return { width, height, refine };
}
