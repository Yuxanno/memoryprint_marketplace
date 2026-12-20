const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const UPLOADS_DIR = path.join(__dirname, '..', 'public', 'uploads');
const UPLOAD_TMP_DIR = path.join(UPLOADS_DIR, '.tmp');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif', '.heic', '.heif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mpeg', '.mpg', '.3gp', '.mkv', '.ogv', '.ogg']);
const WEB_SAFE_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);

function ensureDirs() {
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_TMP_DIR)) fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
}

function getExt(filename = '') {
  return path.extname(String(filename || '')).toLowerCase();
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(String(url || ''));
}

function isImageUrl(url) {
  return /\.(jpe?g|png|webp|gif|svg|avif)(\?|#|$)/i.test(String(url || ''));
}

function isVideoFile(file) {
  const mime = String(file?.mimetype || '').toLowerCase();
  const ext = getExt(file?.originalname || '');
  return mime.startsWith('video/') || VIDEO_EXTS.has(ext);
}

function isImageFile(file) {
  const mime = String(file?.mimetype || '').toLowerCase();
  const ext = getExt(file?.originalname || '');
  return mime.startsWith('image/') || IMAGE_EXTS.has(ext);
}

function isAllowedMediaFile(file) {
  return isImageFile(file) || isVideoFile(file);
}

function resolveFfmpegBin() {
  try {
    const staticBin = require('ffmpeg-static');
    if (staticBin && fs.existsSync(staticBin)) return staticBin;
  } catch {
    // fallback to system ffmpeg
  }
  return 'ffmpeg';
}

function loadSharp() {
  try {
    return require('sharp');
  } catch {
    return null;
  }
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}

function runFfmpeg(args) {
  const ffmpegBin = resolveFfmpegBin();
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.trim().slice(-300)}`));
    });
  });
}

async function compressImage(tempFilePath, originalName, baseName) {
  const ext = getExt(originalName) || '.jpg';
  const originalSize = fs.statSync(tempFilePath).size;

  // SVG — вектор, оставляем как есть
  if (ext === '.svg') {
    const filename = `${baseName}.svg`;
    const destPath = path.join(UPLOADS_DIR, filename);
    fs.copyFileSync(tempFilePath, destPath);
    return {
      url: `/uploads/${filename}`,
      filename,
      type: 'image',
      originalSize,
      savedSize: originalSize
    };
  }

  const sharp = loadSharp();
  if (!sharp) {
    const safeExt = WEB_SAFE_IMAGE_EXTS.has(ext) ? ext : '.jpg';
    const filename = `${baseName}${safeExt}`;
    const destPath = path.join(UPLOADS_DIR, filename);
    fs.copyFileSync(tempFilePath, destPath);
    return {
      url: `/uploads/${filename}`,
      filename,
      type: 'image',
      originalSize,
      savedSize: originalSize
    };
  }

  const isAnimated = ext === '.gif' || ext === '.webp';
  const outFilename = `${baseName}.webp`;
  const outPath = path.join(UPLOADS_DIR, outFilename);

  try {
    let pipeline = sharp(tempFilePath, { animated: isAnimated, failOn: 'none' }).rotate();

    if (!isAnimated) {
      pipeline = pipeline.resize({
        width: 1920,
        height: 1920,
        fit: 'inside',
        withoutEnlargement: true
      });
    }

    await pipeline
      .webp({
        quality: 92,
        effort: 5,
        smartSubsample: false
      })
      .toFile(outPath);

    const compressedSize = fs.statSync(outPath).size;

    // Если исходник уже был супер-оптимизированным и меньше результата — оставляем исходник
    if (WEB_SAFE_IMAGE_EXTS.has(ext) && compressedSize >= originalSize) {
      safeUnlink(outPath);
      const fallbackName = `${baseName}${ext}`;
      const fallbackPath = path.join(UPLOADS_DIR, fallbackName);
      fs.copyFileSync(tempFilePath, fallbackPath);
      return {
        url: `/uploads/${fallbackName}`,
        filename: fallbackName,
        type: 'image',
        originalSize,
        savedSize: originalSize
      };
    }

    return {
      url: `/uploads/${outFilename}`,
      filename: outFilename,
      type: 'image',
      originalSize,
      savedSize: compressedSize
    };
  } catch (err) {
    safeUnlink(outPath);
    // Fallback: если sharp не смог декодировать файл, но расширение безопасное — сохраняем как есть
    if (WEB_SAFE_IMAGE_EXTS.has(ext)) {
      const fallbackName = `${baseName}${ext}`;
      const fallbackPath = path.join(UPLOADS_DIR, fallbackName);
      fs.copyFileSync(tempFilePath, fallbackPath);
      return {
        url: `/uploads/${fallbackName}`,
        filename: fallbackName,
        type: 'image',
        originalSize,
        savedSize: originalSize
      };
    }
    throw err;
  }
}

async function compressVideo(tempFilePath, originalName, baseName) {
  const ext = getExt(originalName) || '.mp4';
  const originalSize = fs.statSync(tempFilePath).size;
  const outFilename = `${baseName}.mp4`;
  const outPath = path.join(UPLOADS_DIR, outFilename);

  // Визуально без потерь (CRF 23, H.264 yuv420p, max 1920px, faststart для мгновенного старта в браузере)
  const vf =
    "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2";

  const args = [
    '-y',
    '-i',
    tempFilePath,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    vf,
    '-movflags',
    '+faststart',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    outPath
  ];

  try {
    await runFfmpeg(args);
    const compressedSize = fs.statSync(outPath).size;

    // Если исходник уже был .mp4 и оказался меньше сжатого — сохраняем меньший
    if (ext === '.mp4' && compressedSize >= originalSize) {
      safeUnlink(outPath);
      fs.copyFileSync(tempFilePath, outPath);
      return {
        url: `/uploads/${outFilename}`,
        filename: outFilename,
        type: 'video',
        originalSize,
        savedSize: originalSize
      };
    }

    return {
      url: `/uploads/${outFilename}`,
      filename: outFilename,
      type: 'video',
      originalSize,
      savedSize: compressedSize
    };
  } catch (err) {
    safeUnlink(outPath);
    // Если ffmpeg недоступен, но файл уже web-совместимый (.mp4 / .webm), сохраняем как есть
    if (ext === '.mp4' || ext === '.webm') {
      const fallbackName = `${baseName}${ext}`;
      const fallbackPath = path.join(UPLOADS_DIR, fallbackName);
      fs.copyFileSync(tempFilePath, fallbackPath);
      console.error('Video compression fallback (saved original):', err.message || err);
      return {
        url: `/uploads/${fallbackName}`,
        filename: fallbackName,
        type: 'video',
        originalSize,
        savedSize: originalSize
      };
    }
    throw new Error('Не удалось обработать видеофайл. Попробуйте MP4, MOV или WebM.');
  }
}

async function processUploadedFile(file) {
  ensureDirs();
  const tempFilePath = file.path;
  const baseName = `mp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  try {
    if (isVideoFile(file)) {
      return await compressVideo(tempFilePath, file.originalname, baseName);
    }
    return await compressImage(tempFilePath, file.originalname, baseName);
  } finally {
    safeUnlink(tempFilePath);
  }
}

function collectProductUploadUrls(product) {
  if (!product) return [];
  const urls = new Set();
  const candidates = [
    product.image,
    product.catalogSheet,
    ...(Array.isArray(product.images) ? product.images : [])
  ];
  for (const raw of candidates) {
    const s = String(raw || '').trim();
    if (s.startsWith('/uploads/')) {
      urls.add(s.split('?')[0]);
    }
  }
  return Array.from(urls);
}

function resolveUploadFilePath(url) {
  const s = String(url || '').trim().split('?')[0];
  if (!s.startsWith('/uploads/')) return '';
  let decoded;
  try {
    decoded = decodeURIComponent(s.slice('/uploads/'.length));
  } catch {
    decoded = s.slice('/uploads/'.length);
  }
  if (!decoded || decoded.includes('..')) return '';
  const abs = path.resolve(UPLOADS_DIR, decoded);
  const uploadsPrefix = path.resolve(UPLOADS_DIR) + path.sep;
  if (!abs.startsWith(uploadsPrefix)) return '';
  return abs;
}

async function cleanupUnusedUploadUrls(urls, { Product, Banner, PriceGroup }) {
  const unique = Array.from(
    new Set(
      (urls || [])
        .map((u) => String(u || '').trim().split('?')[0])
        .filter((u) => u.startsWith('/uploads/'))
    )
  );
  if (!unique.length) return [];

  const deleted = [];
  for (const url of unique) {
    try {
      const [usedInProduct, usedInBanner, usedInPrice] = await Promise.all([
        Product
          ? Product.exists({ $or: [{ image: url }, { images: url }, { catalogSheet: url }] })
          : null,
        Banner ? Banner.exists({ image: url }) : null,
        PriceGroup ? PriceGroup.exists({ catalogImage: url }) : null
      ]);

      if (usedInProduct || usedInBanner || usedInPrice) continue;

      const absPath = resolveUploadFilePath(url);
      if (absPath && fs.existsSync(absPath)) {
        await fs.promises.unlink(absPath);
        deleted.push(url);
      }
    } catch (err) {
      console.error(`Failed to cleanup upload ${url}:`, err.message || err);
    }
  }
  return deleted;
}

module.exports = {
  UPLOADS_DIR,
  UPLOAD_TMP_DIR,
  ensureDirs,
  isVideoUrl,
  isImageUrl,
  isVideoFile,
  isImageFile,
  isAllowedMediaFile,
  processUploadedFile,
  collectProductUploadUrls,
  cleanupUnusedUploadUrls
};
