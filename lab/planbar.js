/* The Lab's bottom bar shows the Firewall-PAL job you are working on. The app saves a short summary in
   localStorage (fpal.lab.plan), so this works in the iframe and in the Lab's own window.
   The mock's practice labs stay behind the "Practice labs" button. */
(function () {
  'use strict';
  const KEY = 'fpal.lab.plan', PRACTICE = 'fpal.lab.practice';
  const dock = document.getElementById('labdock'); if (!dock) return;
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plan = () => { try { return JSON.parse(get(KEY)); } catch (e) { return null; } };
  const appButton = () => { try { return parent !== window && parent.document.getElementById('labforti'); } catch (e) { return null; } };
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const btn = (act, label, cls) => `<span class="btn${cls || ''}" data-fp="${act}">${label}</span>`;

  const css = document.createElement('style');
  css.textContent = '#labdock{flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 28px);box-sizing:border-box}#labdock .fpsum{color:#555}';
  document.head.appendChild(css);

  let practiceHtml = '';
  const obs = new MutationObserver(() => { practiceHtml = dock.innerHTML; paint(); });
  function paint() {
    obs.disconnect();
    // A practice lab other than the first one can only have been picked on purpose.
    const practice = get(PRACTICE) === '1' || !/Marlow &amp; Co/.test(practiceHtml);
    if (practice) dock.innerHTML = practiceHtml + btn('plan', '← My plan');
    else {
      const p = plan();
      const parts = p && p.ok ? [count(p.networks.length, 'network', 'networks'), count(p.policies, 'policy', 'policies')]
        .concat(p.remote ? [`${p.remote} remote staff`] : [], [`${p.added}/${p.networks.length} added to FortiGate`]) : [];
      dock.innerHTML = `<b>Firewall-PAL:</b><span class="fpsum">${p && p.ok ? `<strong>${esc(p.name)}</strong> · ${parts.join(' · ')}` : 'No plan yet. Fill in Client info and it shows here.'}</span>` +
        (p && p.ok ? btn('show', 'Plan summary') + (appButton() ? btn('send', 'Send build', ' g') : '') : '') +
        btn('practice', 'Practice labs') + '<span class="btn" data-lab="reset">↺ Reset Lab</span>';
    }
    // Keep the Ask Bob button clear of the bar when it wraps.
    const bob = document.getElementById('bobbtn'); if (bob && dock.offsetHeight) bob.style.bottom = dock.offsetHeight + 22 + 'px';
    obs.observe(dock, { childList: true });
  }

  function showPlan() {
    const p = plan(), panel = document.getElementById('labp') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'labp' }));
    const rows = p.networks.map(n => `<div class="lrow"><div style="flex:1"><b>${esc(n.name)}</b> <span style="color:#555">${esc(n.type)}</span></div><code>${esc(n.cidr)}</code></div>`).join('');
    panel.innerHTML = `<div class="ovh"><h1>${esc(p.name)}${p.site ? ' · ' + esc(p.site) : ''}</h1><span class="x" data-lab="close">✕</span></div>` +
      `<div style="padding:14px 24px;overflow:auto;flex:1"><p style="font-size:14px;margin:0 0 10px">Address block <code>${esc(p.block)}</code> · ${count(p.policies, 'policy', 'policies')}, then deny everything else · ${p.remote ? p.remote + ' remote staff on VPN' : 'no remote staff'}</p>${rows}</div>` +
      '<div class="ovf"><span class="btn" data-lab="close">Close</span></div>';
    panel.classList.add('on');
  }

  dock.addEventListener('click', e => {
    const t = e.target.closest('[data-fp]'); if (!t) return;
    const act = t.dataset.fp;
    if (act === 'show') showPlan();
    else if (act === 'send') appButton().click();
    else {
      set(PRACTICE, act === 'practice' ? '1' : '0');
      // Leaving another practice lab reloads the first one, which asks first because it wipes the Lab build.
      if (act === 'plan' && !/Marlow &amp; Co/.test(practiceHtml)) {
        if (!confirm('Leave this practice lab? The Lab build is wiped.')) { set(PRACTICE, '1'); return; }
        const go = dock.appendChild(Object.assign(document.createElement('span'), { hidden: true }));
        go.dataset.labgo = 'marlow'; go.click();
        practiceHtml = dock.innerHTML;
        const panel = document.getElementById('labp'); if (panel) panel.classList.remove('on');
      }
      paint();
      if (act === 'practice') { const b = dock.querySelector('[data-lab="brief"]'); if (b) b.click(); }
    }
  });
  addEventListener('storage', e => { if (e.key === KEY) paint(); });

  practiceHtml = dock.innerHTML;
  // The mock opens the practice brief on first visit; only wanted when practising.
  if (get(PRACTICE) !== '1') { const panel = document.getElementById('labp'); if (panel) panel.classList.remove('on'); }
  paint();
  addEventListener('load', paint);
}());
