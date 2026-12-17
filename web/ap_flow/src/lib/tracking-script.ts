/**
 * Builds the public landing-page tracker snippet served from
 * `/api/track/script?slug=<tracking-link-slug>`. It captures page views,
 * form submissions (including lead fields) and WhatsApp button clicks, and
 * forwards them to `/api/track` with UTM/click-id metadata.
 */
export function buildTrackingScript(slug = ""): string {
  const fixedSlug = JSON.stringify(String(slug || "").trim());
  return `(function () {
  var script = document.currentScript || document.querySelector('script[src*="/api/track/script"]');
  var src = null;
  try { src = script && script.src ? new URL(script.src, location.href) : null; } catch (e) {}
  var slug = src && src.searchParams.get('slug') ? src.searchParams.get('slug') : ${fixedSlug};
  if (!slug) {
    try { slug = new URLSearchParams(location.search).get('apf_link') || ''; } catch (e) {}
  }
  if (!slug) return;
  var endpoint = (src ? src.origin : location.origin) + '/api/track';
  var sid = '';
  try { sid = new URLSearchParams(location.search).get('apf_sid') || sessionStorage.getItem('apf_sid') || ''; } catch (e) {}
  if (sid) { try { sessionStorage.setItem('apf_sid', sid); } catch (e) {} }
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
  function meta() {
    var out = {};
    try {
      var params = new URLSearchParams(location.search);
      UTM_KEYS.forEach(function (key) {
        var value = params.get(key);
        if (value) out[key] = value;
      });
    } catch (e) {}
    return out;
  }
  function send(event, extra) {
    var payload = { slug: slug, event: event, sessionId: sid, url: location.href, referrer: document.referrer || '', meta: meta() };
    if (extra) {
      for (var key in extra) {
        if (key === 'meta' && extra.meta) {
          for (var m in extra.meta) payload.meta[m] = extra.meta[m];
        } else if (key !== 'meta') {
          payload[key] = extra[key];
        }
      }
    }
    try {
      fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (e) {}
  }
  function readField(form, names) {
    for (var i = 0; i < names.length; i += 1) {
      var named = form.elements ? form.elements[names[i]] : null;
      if (named && named.value) return String(named.value).trim();
    }
    var inputs = form.querySelectorAll ? form.querySelectorAll('input, textarea') : [];
    for (var j = 0; j < inputs.length; j += 1) {
      var input = inputs[j];
      var hint = ((input.name || '') + ' ' + (input.id || '') + ' ' + (input.placeholder || '')).toLowerCase();
      for (var k = 0; k < names.length; k += 1) {
        if (hint.indexOf(names[k]) !== -1 && input.value) return String(input.value).trim();
      }
    }
    return '';
  }
  function bind() {
    document.addEventListener('submit', function (event) {
      var form = event.target;
      if (!form || form.tagName !== 'FORM') return;
      var lead = {
        name: readField(form, ['full_name', 'fullname', 'name']),
        phone: readField(form, ['phone', 'mobile', 'whatsapp', 'contact']),
        email: readField(form, ['email', 'mail']),
        company: readField(form, ['company', 'organisation', 'organization', 'business']),
        message: readField(form, ['message', 'requirement', 'query', 'description', 'details'])
      };
      if (lead.phone || lead.email || lead.name) send('LEAD', { lead: lead });
      else send('FORM_SUBMIT');
    }, true);
    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!link) return;
      var href = link.getAttribute('href') || '';
      if (href.indexOf('wa.me') !== -1 || href.indexOf('api.whatsapp.com') !== -1 || href.indexOf('whatsapp://') === 0) {
        send('WHATSAPP_CLICK', { meta: { whatsapp_url: href } });
      }
    }, true);
  }
  send('PAGE_VIEW');
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
  window.apfTrack = send;
})();\n`;
}
