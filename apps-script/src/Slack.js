/** Minimální klient pro Slack Web API. Bot potřebuje jen scope chat:write. */

function slackApi(cfg, method, payload) {
  requireConfig(cfg, ['slackToken']);
  var res = UrlFetchApp.fetch('https://slack.com/api/' + method, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + cfg.slackToken },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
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
