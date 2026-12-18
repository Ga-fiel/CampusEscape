// The wall route closes on a hand-inked street; the boss preview bypasses this scene.
const DURATION = 10.3;
const BLACKOUT = 6.45;
const clamp = x => Math.min(1, Math.max(0, x));
const curve = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const art = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style="width:100%;height:100%;display:block">
<defs>
 <pattern id="ae-ruled" width="1" height="33" patternUnits="userSpaceOnUse"><path d="M0 32.5H1" stroke="#52618a" opacity=".2"/></pattern>
 <pattern id="ae-hatch" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M-6 6 6-6M0 12 12 0M6 18 18 6" stroke="#3e517a" opacity=".28"/></pattern>
 <linearGradient id="ae-sky" x2="0" y2="1"><stop stop-color="#56617f"/><stop offset="1" stop-color="#d3cfca"/></linearGradient>
 <radialGradient id="ae-lamp"><stop stop-color="#fff2bf" stop-opacity=".87"/><stop offset="1" stop-color="#f2d783" stop-opacity="0"/></radialGradient>
 <radialGradient id="ae-edge"><stop offset=".48" stop-color="#17203a" stop-opacity="0"/><stop offset="1" stop-color="#17203a" stop-opacity=".55"/></radialGradient>
</defs>
<path fill="url(#ae-sky)" d="M0 0H1280V720H0z"/>
<path fill="#a9aebb" stroke="#354262" stroke-width="4" d="M0 282V109h122v55h83V83h164v122h96v-30h81v137zm1280-38V133h-138v53h-85v-72H931v126h-97v79z"/>
<g stroke="#536079" stroke-width="3" opacity=".8" fill="none">
 <path d="M29 143h61m-61 34h61m-61 33h61m154-93h83m-83 36h83m-83 36h83m630-44h72m-72 37h72m-72 38h72m142-56h84m-84 38h84"/>
 <path d="M596 313v-88m0 3h22v44h-22m-22-68 102 38 142 12"/>
</g>
<path fill="#9da8bf" stroke="#283757" stroke-width="4" d="M0 253l497 90 100 31L0 494zm1280-17-477 105-88 40 565 113z"/>
<path fill="url(#ae-hatch)" d="M0 253l497 90 100 31L0 494zm1280-17-477 105-88 40 565 113z"/>
<path fill="#b9b7be" stroke="#2f3b60" stroke-width="5" d="M0 494l598-121h114l568 121v226H0z"/>
<path fill="#7b89aa" d="M137 720 612 374h77l445 346z"/>
<g fill="none" stroke="#343f61" stroke-width="3" opacity=".7"><path d="M0 512l603-138m677 138-565-137M122 720l479-341m545 341L697 378"/><path d="M0 323l497 34m783-42-477 46M0 380l558-15m722 11-514-11"/></g>
<g fill="none" stroke="#f0e8d0" stroke-width="4" opacity=".78"><path stroke-dasharray="14 14" d="m646 394 20 111"/><path d="m671 541 9 48m6 43 11 64"/></g>
<g stroke="#243251" stroke-linecap="round" stroke-linejoin="round" fill="none">
 <path d="M754 500V218q0-46-41-46h-22" stroke-width="11"/><path d="M759 502h-15m-68-321 14-11h37l11 14-15 8h-32z" stroke-width="5"/>
 <path d="M820 444V278q0-21-26-21h-9" stroke-width="4"/>
</g>
<g id="ae-light">
 <ellipse cx="706" cy="203" rx="190" ry="208" fill="url(#ae-lamp)"/>
 <ellipse cx="657" cy="487" rx="272" ry="98" fill="url(#ae-lamp)" opacity=".75"/>
 <path d="m694 181 44 2-15 9h-32z" fill="#fbebac"/>
</g>
<ellipse cx="670" cy="519" rx="44" ry="10" fill="#293250" opacity=".44"/>
<!-- A student outline: shoulders, hanging sleeve, backpack seam and quiet eyes. -->
<g fill="#202641" stroke="#171e38" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
 <path d="m640 463 9-31 8-8 1-11 23-5 6 16 14 11 6 28-7 19-6-3-1 36-13 2-4-34-8 1-7 35-15-2 7-37-9 3z"/>
 <path d="M660 420q-13-8-10-29 2-16 22-18 18 1 22 17-5 5-9 5l-2 15q-9 15-23 10z"/>
 <path d="M659 431q-10 18-8 39m39-34q9 16 7 27m-34 9 24-1" fill="none" stroke="#4c5b78" stroke-width="2"/>
 <path d="M665 400h4m8 0h4" fill="none" stroke="#ddd7c7" stroke-width="2" opacity=".6"/>
</g>
<path fill="url(#ae-ruled)" d="M0 0H1280V720H0z"/>
<path fill="url(#ae-edge)" d="M0 0H1280V720H0z"/>
</svg>`;
const shadowArt = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style="display:block;width:100%;height:100%">
<path fill="#11182e" d="M665 500 1055 453 991 492 1195 490 1082 539 1280 532V720H0V653l152-66-51-17 283-26-50-22 165-7z"/>
<path d="m665 500 278 29 264 87m-542-116-173 63-315 72m488-135 60 88 124 99m-184-187-38 78-103 120" stroke="#4b5671" fill="none" stroke-width="2" opacity=".45"/>
</svg>`;

export function createOutsideTransition({ document, window, sound, onDone }) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let time = 0, active = true, darkened = false;
  const el = document.createElement('section');
  el.id = 'outside-transition';
  el.setAttribute('aria-label', '门外有人');
  Object.assign(el.style, { position:'fixed', inset:'0', zIndex:'28', overflow:'hidden', opacity:'0', color:'#273352',
    fontFamily:'"Microsoft YaHei","Noto Sans SC",sans-serif', pointerEvents:'auto' });
  const scenery = document.createElement('div');
  scenery.innerHTML = art;
  Object.assign(scenery.style, { position:'absolute', inset:'0', transformOrigin:'51% 68%' });
  const light = scenery.querySelector?.('#ae-light');
  const dim = document.createElement('div');
  Object.assign(dim.style, { position:'absolute', inset:'0', background:'#0c1329', opacity:'0' });
  const shadow = document.createElement('div');
  shadow.innerHTML = shadowArt;
  Object.assign(shadow.style, { position:'absolute', inset:'0', transformOrigin:'52% 69%', opacity:'0' });
  const card = document.createElement('p');
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');
  Object.assign(card.style, { margin:'0', position:'absolute', left:'50%', bottom:'14%', transform:'translateX(-50%)',
    width:'max-content', maxWidth:'min(82vw, 46rem)', padding:'.7em 1.15em', background:'#faf5e5', color:'#232e52',
    border:'1px solid #344470', boxShadow:'3px 3px 0 #959bb4', textAlign:'center', fontSize:'clamp(16px, 2.45vw, 25px)',
    lineHeight:'1.5', opacity:'0' });
  const skipButton = document.createElement('button');
  skipButton.type = 'button';
  skipButton.textContent = '跳过 · Enter';
  Object.assign(skipButton.style, { position:'absolute', bottom:'4%', right:'4%', color:'#f3efdf', background:'#172240',
    border:'1px solid #a9b1cb', borderRadius:'3px', padding:'.4em .8em', font:'inherit', pointerEvents:'auto' });
  const closing = document.createElement('div');
  Object.assign(closing.style, { position:'absolute', inset:'0', background:'#11182e', opacity:'0' });
  const finish = () => {
    if (!active) return;
    active = false;
    el.remove?.();
    onDone();
  };
  skipButton.addEventListener('click', event => { event?.stopPropagation(); finish(); });
  el.append(scenery, dim, shadow, closing, card, skipButton);
  document.body?.appendChild(el);
  sound.cue('outside-street');
  return {
    skip: finish,
    update(seconds) {
      if (!active) return;
      time += seconds;
      if (time >= DURATION) { finish(); return; }
      if (!darkened && time >= BLACKOUT) { darkened = true; sound.cue('outside-shadow'); }
      el.style.opacity = String(curve(time / 0.65));
      const pitchBlack = curve((time - BLACKOUT) / 0.22);
      const spill = curve((time - BLACKOUT - 0.1) / 2.5);
      if (light) light.style.opacity = String(1 - pitchBlack);
      dim.style.opacity = String(0.68 * pitchBlack);
      shadow.style.opacity = String(reduced ? spill : curve(spill * 3));
      if (!reduced) {
        scenery.style.transform = `scale(${1 + curve(time / 6.3) * 0.12})`;
        shadow.style.transform = `scale(${0.16 + spill * 3.7})`;
      }
      closing.style.opacity = String(curve((time - 8.9) / 0.9));
      const caption = time < 2.9
        ? ['墙外，真的安静了。', 0.5, 2.9]
        : time < BLACKOUT
          ? ['张三：你终于肯停下来看看了。可这场考试，还没结束。', 2.9, BLACKOUT]
          : ['路灯灭了，张三的影子却还在长。', BLACKOUT + 0.3, 10.2];
      if (card.textContent !== caption[0]) card.textContent = caption[0];
      card.style.opacity = String(curve((time - caption[1]) / 0.35) * (1 - curve((time - caption[2] + 0.28) / 0.28)));
    },
    state: () => ({ active, time, duration: DURATION }),
  };
}
