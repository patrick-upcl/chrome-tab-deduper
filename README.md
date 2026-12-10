# Tab Deduper (Chrome Extension)

![Tab Deduper overview](screenshot.png)

By default, whenever any tab navigates to a URL that is already open (in a new tab or an existing tab), this extension switches focus to the existing tab instead of leaving a duplicate open (new tabs are closed; existing tabs step back to their previous page).

If you insist (open the same URL a **2nd time within 1 minute**), it opens a small confirmation popup asking **"Do you want a second tab?"** so you can either open the duplicate tab or keep the existing one.

## Install in Chrome (no `git clone` needed)

1. Download **`tab-deduper-v1.1.1.zip`** from the [latest GitHub Release](https://github.com/patrick-upcl/chrome-tab-deduper/releases/latest) and unzip it
2. Open `chrome://extensions`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select the unzipped folder
