// Service worker. Stateless: it holds no timers and no data.
// Its only job is to open the side panel when the toolbar icon is clicked.
(async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.error('Could not set side panel behavior', err);
  }
})();
