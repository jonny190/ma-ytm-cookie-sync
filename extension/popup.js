const $ = (id) => document.getElementById(id);

function formatTime(ms) {
  if (!ms) return "never";
  return new Date(ms).toLocaleString();
}

function showResult(result) {
  const box = $("result");
  if (!result) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.textContent = `${result.message}${result.trigger ? ` (${result.trigger})` : ""}`;
  box.classList.toggle("ok", result.ok === true);
  box.classList.toggle("bad", result.ok === false);
}

async function refresh() {
  const status = await browser.runtime.sendMessage({ type: "get-status" });
  $("server").textContent = status.maUrl || "not set";
  $("container").textContent = status.containerName || "not selected";
  $("lastPush").textContent = formatTime(status.state?.lastPushAt);
  $("lastAttempt").textContent = formatTime(status.state?.lastAttemptAt);
  $("nextCheck").textContent = status.pendingDebounce
    ? `cookie change pending, ${formatTime(status.pendingDebounce)}`
    : formatTime(status.nextHeartbeat);
  if (!status.configured) {
    showResult({ ok: false, message: "Not configured yet. Open the options page." });
  } else {
    showResult(status.state?.lastResult || null);
  }
  $("sync").disabled = status.syncing;
}

$("sync").addEventListener("click", async () => {
  $("sync").disabled = true;
  showResult({ message: "Syncing..." });
  try {
    const result = await browser.runtime.sendMessage({ type: "sync-now", force: true });
    showResult(result);
  } catch (error) {
    showResult({ ok: false, message: error.message });
  } finally {
    await refresh();
  }
});

$("options").addEventListener("click", () => browser.runtime.openOptionsPage());

refresh().catch((error) => showResult({ ok: false, message: error.message }));
