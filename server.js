const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const archiver = require('archiver');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure upload directories exist
const uploadDir = path.join(__dirname, 'uploads');
const compressedDir = path.join(__dirname, 'compressed');
[uploadDir, compressedDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('不支持的图片格式'), false);
    }
  }
});

// Store file metadata and processing status
const fileStore = new Map();

// Compress image function
async function compressImage(inputPath, outputPath, options) {
  const { quality = 70, format = 'original' } = options;
  let pipeline = sharp(inputPath);

  const ext = path.extname(outputPath).toLowerCase();

  if (format === 'webp' || ext === '.webp') {
    pipeline = pipeline.webp({ quality });
  } else if (format === 'jpeg' || format === 'jpg' || ext === '.jpg' || ext === '.jpeg') {
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  } else if (format === 'png' || ext === '.png') {
    pipeline = pipeline.png({ compressionLevel: Math.floor((100 - quality) / 11) });
  } else {
    pipeline = pipeline.jpeg({ quality });
  }

  await pipeline.toFile(outputPath);
}

// API Routes

// Upload files
app.post('/api/upload', upload.array('files', 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: '没有上传文件' });
    }

    const results = [];
    for (const file of req.files) {
      const metadata = await sharp(file.path).metadata();
      const stats = fs.statSync(file.path);

      const fileData = {
        id: path.basename(file.path, path.extname(file.path)),
        name: file.originalname,
        originalPath: file.path,
        originalSize: stats.size,
        width: metadata.width,
        height: metadata.height,
        format: metadata.format,
        status: 'uploaded'
      };

      fileStore.set(fileData.id, fileData);
      results.push({
        id: fileData.id,
        name: fileData.name,
        originalSize: fileData.originalSize,
        width: fileData.width,
        height: fileData.height,
        format: fileData.format
      });
    }

    res.json({ success: true, files: results });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Compress images
app.post('/api/compress', express.json(), async (req, res) => {
  try {
    const { fileIds, quality = 70, format = 'original' } = req.body;

    if (!fileIds || fileIds.length === 0) {
      return res.status(400).json({ success: false, message: '没有选择文件' });
    }

    const jobs = [];

    for (const id of fileIds) {
      const fileData = fileStore.get(id);
      if (!fileData) continue;

      const ext = format === 'webp' ? '.webp' :
                  format === 'jpeg' ? '.jpg' :
                  format === 'png' ? '.png' :
                  path.extname(fileData.originalPath);

      const outputPath = path.join(compressedDir, id + '_compressed' + ext);

      fileData.status = 'processing';
      fileData.compressedPath = outputPath;
      fileData.compressedSize = null;

      const job = { id, status: 'processing' };
      jobs.push(job);

      // Process asynchronously
      compressImage(fileData.originalPath, outputPath, { quality, format })
        .then(async () => {
          const stats = fs.statSync(outputPath);
          fileData.compressedSize = stats.size;
          fileData.status = 'completed';
          fileData.quality = quality;
          fileData.format = format;

          // Generate preview
          const previewBuffer = await sharp(outputPath)
            .resize(200, 200, { fit: 'inside' })
            .toBuffer();
          fileData.preview = `data:image/jpeg;base64,${previewBuffer.toString('base64')}`;
        })
        .catch(err => {
          console.error('Compress error for', id, err);
          fileData.status = 'failed';
          fileData.error = err.message;
        });
    }

    res.json({ success: true, jobs });
  } catch (error) {
    console.error('Compress error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get file status
app.get('/api/status/:id', async (req, res) => {
  const { id } = req.params;
  const fileData = fileStore.get(id);

  if (!fileData) {
    return res.status(404).json({ success: false, message: '文件不存在' });
  }

  const response = {
    id: fileData.id,
    name: fileData.name,
    status: fileData.status,
    originalSize: fileData.originalSize,
    compressedSize: fileData.compressedSize,
    width: fileData.width,
    height: fileData.height,
    error: fileData.error
  };

  if (fileData.status === 'completed') {
    response.quality = fileData.quality;
    response.format = fileData.format;
    response.preview = fileData.preview;
  }

  res.json(response);
});

// Download single file
app.get('/api/download/:id', (req, res) => {
  const { id } = req.params;
  const fileData = fileStore.get(id);

  if (!fileData || !fileData.compressedPath || !fs.existsSync(fileData.compressedPath)) {
    return res.status(404).json({ success: false, message: '文件不存在' });
  }

  const ext = path.extname(fileData.compressedPath);
  const downloadName = fileData.name.replace(/\.[^.]+$/, '') + '_compressed' + ext;

  res.download(fileData.compressedPath, downloadName);
});

// Download all as ZIP
app.get('/api/download-all', (req, res) => {
  const completedFiles = Array.from(fileStore.values())
    .filter(f => f.status === 'completed' && f.compressedPath);

  if (completedFiles.length === 0) {
    return res.status(400).json({ success: false, message: '没有可下载的文件' });
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename=compressed_images.zip');

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.pipe(res);

  for (const file of completedFiles) {
    const ext = path.extname(file.compressedPath);
    const name = file.name.replace(/\.[^.]+$/, '') + '_compressed' + ext;
    archive.file(file.compressedPath, { name });
  }

  archive.finalize();
});

// Get all files
app.get('/api/files', (req, res) => {
  const files = Array.from(fileStore.values())
    .filter(f => f.status !== 'processing')
    .map(f => ({
      id: f.id,
      name: f.name,
      status: f.status,
      originalSize: f.originalSize,
      compressedSize: f.compressedSize,
      preview: f.preview,
      error: f.error
    }));

  res.json({ success: true, files });
});

// Clear all files
app.delete('/api/files', (req, res) => {
  // Clean up files from disk
  for (const [id, fileData] of fileStore) {
    if (fileData.originalPath && fs.existsSync(fileData.originalPath)) {
      fs.unlinkSync(fileData.originalPath);
    }
    if (fileData.compressedPath && fs.existsSync(fileData.compressedPath)) {
      fs.unlinkSync(fileData.compressedPath);
    }
  }
  fileStore.clear();
  res.json({ success: true });
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ success: false, message: err.message || '服务器错误' });
});

app.listen(PORT, () => {
  console.log(`图片压缩服务已启动: http://localhost:${PORT}`);
});