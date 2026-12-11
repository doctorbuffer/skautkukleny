/** Minimální klient pro Slack Web API (chat.postMessage). */

/**
 * Pošle zprávu do kanálu, volitelně do vlákna. Vrací ts zprávy.
 * Při chybě vyhodí výjimku – volající ji zaloguje a upozorní správce.
 */
function slackPost(cfg, text, threadTs) {
  requireConfig(cfg, ['slackToken', 'slackChannelId']);
  var payload = { channel: cfg.slackChannelId, text: text, unfurl_links: false };
  if (threadTs) payload.thread_ts = threadTs;
  var res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + cfg.slackToken },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (err) { /* níže */ }
  if (res.getResponseCode() !== 200 || !body.ok) {
    throw new Error('Slack chat.postMessage selhal: HTTP ' + res.getResponseCode() +
      ', error=' + (body.error || 'neznámá odpověď'));
  }
  return body.ts;
}
