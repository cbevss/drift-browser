const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => ipcRenderer.on(channel, (_e, ...args) => fn(...args));
const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('drift', {
  // events from main
  onShortcut: on('shortcut'),
  onOpenTab: on('open-tab'),
  onSettings: on('settings:changed'),
  onBookmarks: on('bookmarks:changed'),
  onGame: on('game:changed'),
  onFocus: on('app:focus'),
  preconnect: (url) => ipcRenderer.send('net:preconnect', url),
  onDownload: on('downloads:update'),
  onBlocked: on('adblock:blocked'),
  onConfirmClose: on('app:confirm-close'),
  confirmClose: invoke('app:close-confirmed'),
  onUpdate: on('update:status'),
  getUpdate: invoke('update:get'),
  checkUpdate: invoke('update:check'),
  installUpdate: invoke('update:install'),

  // passwords & cards
  onAutofillPage: on('af:page'),
  onAutofillFocus: on('af:focus'),
  onAutofillOffer: on('af:offer'),
  autofillSave: invoke('af:save'),
  autofillDismiss: invoke('af:dismiss'),
  fillLogin: invoke('af:fill-login'),
  generatePassword: invoke('af:generate'),
  useGenerated: invoke('af:use-generated'),
  fillCard: invoke('af:fill-card'),
  vaultList: invoke('vault:list'),
  vaultCopy: invoke('vault:copy'),
  vaultRemove: invoke('vault:remove'),

  // settings
  getSettings: invoke('settings:get'),
  setSettings: invoke('settings:set'),
  resetSettings: invoke('settings:reset'),

  // bookmarks & history
  getBookmarks: invoke('bookmarks:get'),
  toggleBookmark: invoke('bookmarks:toggle'),
  removeBookmark: invoke('bookmarks:remove'),
  renameBookmark: invoke('bookmarks:rename'),
  moveBookmark: invoke('bookmarks:move'),
  addHistory: (entry) => ipcRenderer.send('history:add', entry),
  queryHistory: invoke('history:query'),
  removeHistory: invoke('history:remove'),
  clearHistory: invoke('history:clear'),
  suggest: invoke('omnibox:suggest'),

  // session
  saveSession: (data) => ipcRenderer.send('session:save', data),
  getSession: invoke('session:get'),
  launchUrls: invoke('app:launch-urls'),
  setTabCount: (n) => ipcRenderer.send('tabs:count', n),

  // downloads & files
  listDownloads: invoke('downloads:list'),
  downloadAction: invoke('downloads:action'),
  clearDownloads: invoke('downloads:clear'),
  openDownloadsFolder: invoke('files:open-downloads'),
  openFolder: invoke('files:open-folder'),
  isDir: invoke('files:is-dir'),

  // system
  metrics: invoke('perf:metrics'),
  getGame: invoke('game:get'),
  toggleGame: invoke('game:toggle'),
  httpsFallback: invoke('net:https-fallback'),
  testVpn: invoke('vpn:test'),
  info: invoke('app:info'),
  relaunch: invoke('app:relaunch'),
  setDefaultBrowser: invoke('app:set-default-browser'),
  clearData: invoke('app:clear-data'),
  copy: invoke('clipboard:write'),
  pickFolder: invoke('dialog:pick-folder'),
  pickExe: invoke('dialog:pick-exe'),
  toggleFullscreen: invoke('window:fullscreen'),
});
