/* The push services of Apple, Google, Mozilla and Microsoft: the only ones notifications go to.
   A name that starts with a dot stands for every host below it. */
const HOSTS = [
  // Apple: "allow access for https://*.push.apple.com"
  // https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
  '.push.apple.com',
  // Google, for Chrome and the browsers built on it: kPushMessagingGcmEndpoint, kPushMessagingWebpushEndpoint
  // https://github.com/chromium/chromium/blob/main/components/push_messaging/push_messaging_constants.cc
  'fcm.googleapis.com',
  // Mozilla: "Endpoint: https://updates.push.services.mozilla.com/", and push.services.mozilla.com in the examples
  // https://autopush.readthedocs.io/en/latest/ https://mozilla-services.github.io/autopush-rs/http.html
  'push.services.mozilla.com', '.push.services.mozilla.com',
  // Microsoft: "exactly notify.windows.com or ends with .notify.windows.com"
  // https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/request-create-save-notification-channel
  'notify.windows.com', '.notify.windows.com'
];

/** The address to send to, in its normal spelling, or null when it is not of a known push service. */
export function pushAddress(endpoint) {
  const url = typeof endpoint === 'string' ? URL.parse(endpoint) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname;                            // already lower case
  if (!host.split('.').every(Boolean)) return null;     // a dot at the end, or an empty part
  return HOSTS.some(known => known.startsWith('.') ? host.endsWith(known) : host === known) ? url.href : null;
}
