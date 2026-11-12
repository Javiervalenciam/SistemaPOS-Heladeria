// main.js — Heladería Tropical POS 2.0
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// Modo portátil: los datos viajan junto al ejecutable.
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'HeladeriaPOS-datos'));
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'HeladeriaTropicalPOS'));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#f4eee2',
    autoHideMenuBar: true,
    title: 'Heladería Tropical POS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'app', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // La única navegación permitida es la app local.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(false);
  });

  // Evita el zoom accidental (pellizco o rueda) en la pantalla de caja.
  mainWindow.webContents.setVisualZoomLevelLimits(1, 1);
}

/* ------------------------------------------------------------------ *
 * IPC: guardado de archivos con diálogo nativo
 * ------------------------------------------------------------------ */
ipcMain.handle('file:save', async (event, payload = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const kind = payload.kind === 'csv' ? 'csv' : 'json';
  const safeName = String(payload.filename || `heladeria-${Date.now()}.${kind}`).replace(/[<>:"/\\|?*]/g, '-');
  const content = String(payload.content === undefined ? '' : payload.content);

  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: kind === 'csv' ? 'Exportar CSV' : 'Guardar respaldo',
    defaultPath: path.join(app.getPath('documents'), safeName),
    filters: kind === 'csv'
      ? [{ name: 'Hoja de cálculo CSV', extensions: ['csv'] }]
      : [{ name: 'Respaldo JSON', extensions: ['json'] }]
  });

  if (canceled || !filePath) return { saved: false };

  try {
    await fs.promises.writeFile(filePath, content, 'utf8');
    return { saved: true, path: filePath };
  } catch (error) {
    return { saved: false, error: error.message };
  }
});

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  dataPath: app.getPath('userData')
}));

/* ------------------------------------------------------------------ *
 * Ciclo de vida
 * ------------------------------------------------------------------ */
if (gotLock) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
