const params = new URLSearchParams(window.location.search);
const targetUrl = params.get("url") ?? "";
const rawWindowId = Number(params.get("windowId"));
const windowId = Number.isFinite(rawWindowId) ? rawWindowId : undefined;

const urlEl = document.getElementById("target-url");
urlEl.textContent = targetUrl;
urlEl.title = targetUrl;

const openBtn = document.getElementById("open-btn");
let submitting = false;

async function confirmSecondTab() {
  if (submitting) return;
  submitting = true;
  openBtn.disabled = true;

  if (targetUrl) {
    await chrome.runtime.sendMessage({
      type: "OPEN_SECOND_TAB",
      url: targetUrl,
      windowId,
    });
  }
  window.close();
}

openBtn.addEventListener("click", confirmSecondTab);
document.getElementById("cancel-btn").addEventListener("click", () => window.close());

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    window.close();
  } else if (event.key === "Enter") {
    event.preventDefault();
    confirmSecondTab();
  }
});
