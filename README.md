# Tab Deduper (Chrome Extension)

![Tab Deduper overview](screenshot.png)

By default, whenever any tab navigates to a URL that is already open (in a new tab or an existing tab), this extension switches focus to the existing tab instead of leaving a duplicate open (new tabs are closed; existing tabs step back to their previous page).

If you insist (open the same URL a **2nd time within 1 minute**), it opens a small confirmation popup asking **"Do you want a second tab?"** so you can either open the duplicate tab or keep the existing one.

## Install / Reload in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select `/Users/patrick/git/chrome-tab-deduper` (or click **Reload** on the extension card after updates)
