/**
 * Minimální klient pro Slack Web API.
 * Scopes bota: chat:write (zprávy), files:write (QR obrázek ve vlákně).
 */

function slackApi(cfg, method, payload, asForm) {
  requireConfig(cfg, ['slackToken']);
  var opts = {
    method: 'post',
    headers: { Authorization: 'Bearer ' + cfg.slackToken },
    muteHttpExceptions: true
  };
  if (asForm) {
    opts.payload = payload; // application/x-www-form-urlencoded
  } else {
    opts.contentType = 'application/json; charset=utf-8';
    opts.payload = JSON.stringify(payload);
  }
  var res = UrlFetchApp.fetch('https://slack.com/api/' + method, opts);
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (err) { /* níže */ }
  if (res.getResponseCode() !== 200 || !body.ok) {
    throw new Error('Slack ' + method + ' selhal: HTTP ' + res.getResponseCode() +
      ', error=' + (body.error || 'neznámá odpověď'));
  }
  return body;
}

/** Pošle zprávu do kanálu, volitelně do vlákna a s bloky. Vrací ts zprávy. */
function slackPost(cfg, text, threadTs, blocks) {
  requireConfig(cfg, ['slackChannelId']);
  var payload = { channel: cfg.slackChannelId, text: text, unfurl_links: false };
  if (threadTs) payload.thread_ts = threadTs;
  if (blocks) payload.blocks = blocks;
  return slackApi(cfg, 'chat.postMessage', payload).ts;
}

/** Přepíše existující zprávu bota (např. po změně stavu jiná tlačítka). */
function slackUpdate(cfg, ts, text, blocks) {
  requireConfig(cfg, ['slackChannelId']);
  slackApi(cfg, 'chat.update', { channel: cfg.slackChannelId, ts: ts, text: text, blocks: blocks || [] });
}

/** Odpověď viditelná jen tomu, kdo klikl (přes response_url z interakce). */
function slackEphemeral(responseUrl, text) {
  if (!responseUrl || responseUrl.indexOf('https://hooks.slack.com/') !== 0) return;
  UrlFetchApp.fetch(responseUrl, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    payload: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text: text }),
    muteHttpExceptions: true
  });
}

/**
 * Nahraje soubor do vlákna (files.getUploadURLExternal → upload →
 * files.completeUploadExternal). Vyžaduje scope files:write.
 */
function slackUploadToThread(cfg, blob, title, threadTs, comment) {
  requireConfig(cfg, ['slackChannelId']);
  var bytes = blob.getBytes();
  var up = slackApi(cfg, 'files.getUploadURLExternal',
    { filename: blob.getName(), length: String(bytes.length) }, true);
  var res = UrlFetchApp.fetch(up.upload_url, { method: 'post', payload: blob, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('Slack upload selhal: HTTP ' + res.getResponseCode());
  }
  slackApi(cfg, 'files.completeUploadExternal', {
    files: JSON.stringify([{ id: up.file_id, title: title }]),
    channel_id: cfg.slackChannelId,
    thread_ts: threadTs,
    initial_comment: comment
  }, true);
}
