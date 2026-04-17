// State
let uploadedFiles = [];
let selectedQuality = 70;
let selectedFormat = 'original';
let pollIntervals = [];

// DOM Elements
const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');
const settingsSection = document.getElementById('settingsSection');
const resultsSection = document.getElementById('resultsSection');
const resultsList = document.getElementById('resultsList');
const compressBtn = document.getElementById('compressBtn');
const downloadAllBtn = document.getElementById('downloadAllBtn');
const clearBtn = document.getElementById('clearBtn');
const qualitySlider = document.getElementById('qualitySlider');
const sliderValue = document.getElementById('sliderValue');

// Initialize
document.addEventListener('DOMContentLoaded', init);

function init() {
  setupUploadArea();
  setupQualityButtons();
  setupFormatButtons();
  setupSlider();
  setupCompressButton();
  setupDownloadButtons();
}

// Upload Area
function setupUploadArea() {
  // Click to upload
  uploadArea.addEventListener('click', () => fileInput.click());

  // File input change
  fileInput.addEventListener('change', handleFileSelect);

  // Drag and drop
  uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
  });

  uploadArea.addEventListener('dragleave', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
  });

  uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    const files = Array.from(e.dataTransfer.files);
    processFiles(files);
  });
}

function handleFileSelect(e) {
  const files = Array.from(e.target.files);
  processFiles(files);
  e.target.value = '';
}

async function processFiles(files) {
  const validFiles = files.filter(file => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const maxSize = 20 * 1024 * 1024; // 20MB

    if (!allowedTypes.includes(file.type)) {
      showToast('不支持的图片格式: ' + file.name, 'error');
      return false;
    }
    if (file.size > maxSize) {
      showToast('文件超过 20MB 限制: ' + file.name, 'error');
      return false;
    }
    return true;
  });

  if (validFiles.length === 0) return;
  if (validFiles.length > 10) {
    showToast('单次最多上传 10 张图片', 'error');
    return;
  }

  try {
    const formData = new FormData();
    validFiles.forEach(file => formData.append('files', file));

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData
    });

    const data = await response.json();

    if (data.success) {
      uploadedFiles = data.files.map(f => ({
        ...f,
        status: 'uploaded',
        compressedSize: null,
        preview: null
      }));
      showSettingsSection();
      showToast(`已上传 ${data.files.length} 张图片`, 'success');
    } else {
      showToast(data.message || '上传失败', 'error');
    }
  } catch (error) {
    console.error('Upload error:', error);
    showToast('上传失败，请重试', 'error');
  }
}

// Quality Buttons
function setupQualityButtons() {
  const buttons = document.querySelectorAll('.quality-btn');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedQuality = parseInt(btn.dataset.quality);
      qualitySlider.value = selectedQuality;
      sliderValue.textContent = selectedQuality + '%';
    });
  });
}

// Format Buttons
function setupFormatButtons() {
  const buttons = document.querySelectorAll('.format-btn');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedFormat = btn.dataset.format;
    });
  });
}

// Slider
function setupSlider() {
  qualitySlider.addEventListener('input', (e) => {
    selectedQuality = parseInt(e.target.value);
    sliderValue.textContent = selectedQuality + '%';
    // Remove active from preset buttons
    document.querySelectorAll('.quality-btn').forEach(btn => btn.classList.remove('active'));
  });
}

// Show Sections
function showSettingsSection() {
  settingsSection.style.display = 'block';
  resultsSection.style.display = 'block';
  renderResults();
}

// Compress Button
function setupCompressButton() {
  compressBtn.addEventListener('click', startCompression);
}

async function startCompression() {
  if (uploadedFiles.length === 0) return;

  compressBtn.disabled = true;
  compressBtn.innerHTML = '<span class="spinner"></span> 处理中...';

  try {
    const response = await fetch('/api/compress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileIds: uploadedFiles.map(f => f.id),
        quality: selectedQuality,
        format: selectedFormat
      })
    });

    const data = await response.json();

    if (data.success) {
      // Start polling for status
      uploadedFiles.forEach(f => {
        f.status = 'processing';
        pollFileStatus(f.id);
      });
      renderResults();
      showToast('开始压缩处理', 'success');
    } else {
      showToast(data.message || '压缩失败', 'error');
      compressBtn.disabled = false;
      compressBtn.innerHTML = `
        <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
          <polyline points="17,21 17,13 7,13 7,21"/>
          <polyline points="7,3 7,8 15,8"/>
        </svg>
        开始压缩
      `;
    }
  } catch (error) {
    console.error('Compress error:', error);
    showToast('压缩失败，请重试', 'error');
    compressBtn.disabled = false;
    compressBtn.innerHTML = `
      <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
        <polyline points="17,21 17,13 7,13 7,21"/>
        <polyline points="7,3 7,8 15,8"/>
      </svg>
      开始压缩
    `;
  }
}

// Poll for file status
function pollFileStatus(fileId) {
  const interval = setInterval(async () => {
    try {
      const response = await fetch(`/api/status/${fileId}`);
      const data = await response.json();

      const file = uploadedFiles.find(f => f.id === fileId);
      if (!file) {
        clearInterval(interval);
        return;
      }

      file.status = data.status;
      if (data.compressedSize) {
        file.compressedSize = data.compressedSize;
      }
      if (data.preview) {
        file.preview = data.preview;
      }

      renderResults();

      if (data.status === 'completed' || data.status === 'failed') {
        clearInterval(interval);
        checkAllCompleted();
      }
    } catch (error) {
      console.error('Status poll error:', error);
    }
  }, 1000);

  pollIntervals.push(interval);
}

function checkAllCompleted() {
  const allCompleted = uploadedFiles.every(f => f.status === 'completed' || f.status === 'failed');
  if (allCompleted) {
    compressBtn.disabled = false;
    compressBtn.innerHTML = `
      <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
        <polyline points="17,21 17,13 7,13 7,21"/>
        <polyline points="7,3 7,8 15,8"/>
      </svg>
      重新压缩
    `;

    const completedCount = uploadedFiles.filter(f => f.status === 'completed').length;
    if (completedCount > 0) {
      downloadAllBtn.disabled = false;
      showToast(`压缩完成，成功 ${completedCount} 张`, 'success');
    }
  }
}

// Render Results
function renderResults() {
  resultsList.innerHTML = uploadedFiles.map(file => createResultItem(file)).join('');
}

function createResultItem(file) {
  const originalSize = formatSize(file.originalSize);
  const compressedSize = file.compressedSize ? formatSize(file.compressedSize) : '--';
  const compression = file.compressedSize ?
    Math.round((1 - file.compressedSize / file.originalSize) * 100) : 0;
  const compressionText = compression > 0 ? `-${compression}%` : '+0%';

  let statusBadge = '';
  let statusClass = file.status;
  let actionButtons = '';

  switch (file.status) {
    case 'uploaded':
      statusBadge = '等待处理';
      break;
    case 'processing':
      statusBadge = '处理中';
      actionButtons = `
        <div class="progress-container">
          <div class="progress-bar" style="width: 60%"></div>
        </div>
      `;
      break;
    case 'completed':
      statusBadge = '已完成';
      actionButtons = `
        <button class="download-btn" onclick="downloadFile('${file.id}')">
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7,10 12,15 17,10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          下载
        </button>
      `;
      break;
    case 'failed':
      statusBadge = '失败';
      actionButtons = `
        <button class="retry-btn" onclick="retryFile('${file.id}')">重试</button>
      `;
      break;
  }

  const originalPreview = `/api/download/${file.id}`;
  const compressedPreview = file.preview || '';

  return `
    <div class="result-item" data-id="${file.id}">
      <div class="result-header">
        <span class="result-name">
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--text-secondary)">
            <rect x="3" y="3" width="18" height="18" rx="2"/>
            <circle cx="8.5" cy="8.5" r="1.5"/>
            <path d="M21 15l-5-5L5 21"/>
          </svg>
          ${file.name}
        </span>
        <span class="status-badge ${statusClass}">${statusBadge}</span>
      </div>

      <div class="result-preview">
        <div class="preview-box">
          <div class="preview-label">原图</div>
          <div class="preview-image-container">
            <img class="preview-image" src="${originalPreview}" alt="原图" onerror="this.parentElement.innerHTML='<span style=&apos;color:var(--text-secondary)&apos;>预览不可用</span>'">
          </div>
        </div>
        <div class="preview-box">
          <div class="preview-label">压缩后</div>
          <div class="preview-image-container">
            ${file.status === 'completed' && compressedPreview ?
              `<img class="preview-image" src="${compressedPreview}" alt="压缩后">` :
              `<span style="color:var(--text-secondary)">等待处理</span>`
            }
          </div>
        </div>
      </div>

      <div class="result-info">
        <div class="info-item">
          <span class="info-label">尺寸</span>
          <span class="info-value">${file.width} × ${file.height}</span>
        </div>
        <div class="info-item">
          <span class="info-label">原始大小</span>
          <span class="info-value">${originalSize}</span>
        </div>
        <div class="info-item">
          <span class="info-label">压缩后</span>
          <span class="info-value">${compressedSize}</span>
        </div>
        <div class="info-item">
          <span class="info-label">压缩率</span>
          <span class="info-value compression">${compressionText}</span>
        </div>
      </div>

      <div class="result-actions">
        ${actionButtons}
      </div>
    </div>
  `;
}

// Download Functions
function setupDownloadButtons() {
  downloadAllBtn.addEventListener('click', downloadAll);
  clearBtn.addEventListener('click', clearAll);
}

async function downloadFile(fileId) {
  window.location.href = `/api/download/${fileId}`;
}

async function downloadAll() {
  window.location.href = '/api/download-all';
}

async function clearAll() {
  try {
    await fetch('/api/files', { method: 'DELETE' });
    uploadedFiles = [];
    settingsSection.style.display = 'none';
    resultsSection.style.display = 'none';
    resultsList.innerHTML = '';
    downloadAllBtn.disabled = true;
    compressBtn.disabled = false;
    compressBtn.innerHTML = `
      <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
        <polyline points="17,21 17,13 7,13 7,21"/>
        <polyline points="7,3 7,8 15,8"/>
      </svg>
      开始压缩
    `;
    showToast('已清除所有文件', 'success');
  } catch (error) {
    console.error('Clear error:', error);
    showToast('清除失败', 'error');
  }
}

async function retryFile(fileId) {
  const file = uploadedFiles.find(f => f.id === fileId);
  if (!file) return;

  file.status = 'processing';
  file.compressedSize = null;
  renderResults();
  pollFileStatus(fileId);
}

// Utility Functions
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function showToast(message, type = 'info') {
  // Remove existing toast
  const existingToast = document.querySelector('.toast');
  if (existingToast) existingToast.remove();

  // Create new toast
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  // Show toast
  setTimeout(() => toast.classList.add('show'), 10);

  // Hide and remove
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  pollIntervals.forEach(interval => clearInterval(interval));
});