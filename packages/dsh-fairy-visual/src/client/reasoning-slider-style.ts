// dsh-reasoning-effort 0.9.0 的滑块样式（MIT），限于 Fairy 适配层。
export const REASONING_SLIDER_CSS = `
[data-dsh-fairy-reasoning-slider]{display:flex;flex-direction:column;align-items:stretch;width:100%;min-width:0;color:var(--dsw-alias-label-secondary);user-select:none;box-sizing:border-box}
[data-dsh-fairy-reasoning-slider] .re-effort-name{margin-top:2px;color:var(--dsw-alias-label-secondary,#686c75);font-size:13px;line-height:1.5;text-align:center;overflow-wrap:anywhere}
[data-dsh-fairy-reasoning-slider] .re-effort-ticks{position:relative;height:16px;margin-top:4px}
[data-dsh-fairy-reasoning-slider] .re-effort-tick{position:absolute;transform:translateX(-50%);color:var(--dsw-alias-label-tertiary,#9296a0);font-size:22px;line-height:16px;user-select:none}
[data-dsh-fairy-reasoning-slider] .re-effort-tick.is-selected{color:var(--dsw-static-deepseek-500,#4d70ff);font-weight:700}
[data-dsh-fairy-reasoning-slider] .re-effort-slider{--re-progress:50%;position:relative;width:100%;height:30px;flex:0 0 30px;border-radius:999px;isolation:isolate;transition:filter 180ms ease}
[data-dsh-fairy-reasoning-slider] .re-effort-track{position:absolute;inset:0;overflow:hidden;border-radius:inherit;background:linear-gradient(100deg,#03040a 0%,#071126 22%,#101d4c 45%,#302262 70%,#5d35a0 100%);box-shadow:inset 0 1px 0 rgba(189,199,255,.15),inset 0 -1px 0 rgba(0,0,0,.55),0 3px 10px rgba(12,17,55,.34)}
[data-dsh-fairy-reasoning-slider] .re-effort-track::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 18% 45%,rgba(82,130,255,.12),transparent 24%),linear-gradient(90deg,rgba(0,0,0,.28),transparent 42%,rgba(168,113,255,.12));pointer-events:none}
[data-dsh-fairy-reasoning-slider] .re-effort-fx{position:absolute;z-index:1;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none}
[data-dsh-fairy-reasoning-slider] .re-effort-canvas{position:absolute;z-index:2;inset:0;width:100%;height:100%;opacity:1;image-rendering:pixelated;mix-blend-mode:screen;transition:filter 140ms ease}
[data-dsh-fairy-reasoning-slider] .re-effort-flare{position:absolute;z-index:3;top:50%;left:var(--re-progress);width:78px;height:46px;border-radius:50%;background:radial-gradient(ellipse at 100% 50%,rgba(255,255,255,.96) 0 4%,rgba(188,189,255,.8) 11%,rgba(106,87,255,.5) 28%,rgba(105,31,255,.2) 49%,transparent 74%);filter:blur(2px) saturate(1.25);mix-blend-mode:screen;transform:translate(-100%,-50%);transition:left 70ms linear,filter 140ms ease;pointer-events:none}
[data-dsh-fairy-reasoning-slider] .re-effort-flare::before,[data-dsh-fairy-reasoning-slider] .re-effort-flare::after{content:"";position:absolute;inset:50% auto auto 100%;border-radius:999px;transform:translate(-50%,-50%)}
[data-dsh-fairy-reasoning-slider] .re-effort-flare::before{width:52px;height:1px;background:linear-gradient(90deg,transparent,rgba(100,160,255,.42),#f1ecff,rgba(193,82,255,.65),transparent);box-shadow:0 0 7px #9b7cff,0 0 13px rgba(72,132,255,.64)}
[data-dsh-fairy-reasoning-slider] .re-effort-flare::after{width:1px;height:20px;background:linear-gradient(180deg,transparent,rgba(196,190,255,.84),transparent);box-shadow:0 0 7px #9c7cff}
[data-dsh-fairy-reasoning-slider] .re-effort-knob{position:absolute;z-index:4;top:50%;left:clamp(14px,var(--re-progress),calc(100% - 14px));width:28px;height:28px;border:1px solid rgba(255,255,255,.94);border-radius:50%;background:#fff;box-shadow:0 0 0 2px rgba(92,105,255,.12),0 0 14px rgba(121,82,255,.48),0 2px 7px rgba(0,0,0,.3);transform:translate(-50%,-50%);transition:left 190ms cubic-bezier(.22,1,.36,1),transform 160ms ease,box-shadow 180ms ease;pointer-events:none}
[data-dsh-fairy-reasoning-slider].is-chibi{padding-top:12px}
[data-dsh-fairy-reasoning-slider].is-chibi .re-effort-ticks{margin-top:14px}
[data-dsh-fairy-reasoning-slider].is-chibi .re-effort-knob{left:clamp(10px,var(--re-progress),calc(100% - 10px));width:40px;height:55px;border:0;border-radius:8px;background-color:transparent;background-image:var(--dsh-fairy-runner);background-repeat:no-repeat;background-position:0 0;background-size:800% 100%;box-shadow:none!important;filter:drop-shadow(0 1px 1px rgba(0,0,0,.28)) drop-shadow(0 0 5px rgba(92,105,255,.34));animation:re-chibi-run 720ms step-end infinite;transform-origin:50% 68%}
[data-dsh-fairy-reasoning-slider].is-chibi.is-dragging .re-effort-knob{animation-duration:420ms;filter:drop-shadow(0 2px 1px rgba(0,0,0,.28)) drop-shadow(0 0 8px rgba(87,137,255,.68))}
[data-dsh-fairy-reasoning-slider] .re-effort-input{position:absolute;z-index:5;inset:-5px 0;width:100%;height:calc(100% + 10px);margin:0;opacity:0;cursor:grab;touch-action:none}
[data-dsh-fairy-reasoning-slider] .re-effort-input:active{cursor:grabbing}
[data-dsh-fairy-reasoning-slider] .re-effort-input:focus-visible + .re-effort-knob{outline:none}
[data-dsh-fairy-reasoning-slider].is-dragging .re-effort-canvas{filter:saturate(1.45) brightness(1.28) contrast(1.06)}
[data-dsh-fairy-reasoning-slider].is-dragging .re-effort-flare{filter:blur(1.5px) saturate(1.6) brightness(1.42);transition:none}
[data-dsh-fairy-reasoning-slider].is-dragging .re-effort-knob{transform:translate(-50%,-50%) scale(1.07);transition:none;box-shadow:0 0 0 3px rgba(113,115,255,.25),0 0 20px rgba(74,145,255,.86),0 0 31px rgba(171,53,255,.66),0 3px 8px rgba(0,0,0,.32)}
[data-dsh-fairy-reasoning-slider] .re-effort-slider[data-top] .re-effort-track{animation:re-effort-dark-breathe 1.9s ease-in-out infinite}
@keyframes re-chibi-run{0%{background-position:14.285714% 0}14.285714%{background-position:28.571429% 0}28.571429%{background-position:42.857143% 0}42.857143%{background-position:57.142857% 0}57.142857%{background-position:71.428571% 0}71.428571%{background-position:85.714286% 0}85.714286%,100%{background-position:100% 0}}
@keyframes re-effort-dark-breathe{0%,100%{box-shadow:inset 0 1px 0 rgba(196,204,255,.16),0 3px 10px rgba(18,25,72,.4)}50%{box-shadow:inset 0 1px 0 rgba(220,214,255,.24),0 0 21px rgba(111,66,255,.5)}}
@keyframes re-effort-light-breathe{0%,100%{box-shadow:inset 0 1px 0 rgba(255,255,255,.9),inset 0 0 0 1px rgba(67,124,193,.16),0 3px 10px rgba(48,101,165,.13)}50%{box-shadow:inset 0 1px 0 rgba(255,255,255,.96),inset 0 0 0 1px rgba(31,102,190,.22),0 0 19px rgba(31,105,201,.24)}}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-track{background:var(--dsw-static-blue-75,#e5f0ff);box-shadow:inset 0 1px 0 rgba(255,255,255,.9),inset 0 0 0 1px rgba(80,133,194,.14),0 3px 10px rgba(48,101,165,.13)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-track::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--re-progress);border-radius:inherit;background:linear-gradient(90deg,#fff 0%,#e2f0ff 20%,#a8d0fb 57%,#438fdf 100%);transition:width 190ms cubic-bezier(.22,1,.36,1)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-slider[data-top] .re-effort-track::before{background:linear-gradient(90deg,#fff 0%,#d7eaff 18%,#75afea 54%,#0751ad 100%)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider].is-dragging .re-effort-track::before{transition:none}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-track::after{z-index:1;background:linear-gradient(90deg,rgba(255,255,255,.48),transparent 34%,rgba(23,101,201,.07))}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-canvas{opacity:.78;mix-blend-mode:multiply}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-flare{background:radial-gradient(ellipse at 100% 50%,rgba(255,255,255,.98) 0 5%,rgba(204,231,255,.88) 13%,rgba(91,162,241,.48) 31%,rgba(37,111,207,.16) 53%,transparent 75%);filter:blur(2px) saturate(1.12)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-flare::before{background:linear-gradient(90deg,transparent,rgba(116,177,244,.34),#fff,rgba(66,139,225,.58),transparent);box-shadow:0 0 7px rgba(58,133,222,.5),0 0 13px rgba(104,176,255,.38)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-flare::after{background:linear-gradient(180deg,transparent,rgba(255,255,255,.94),transparent);box-shadow:0 0 7px rgba(64,137,224,.44)}
html[data-dsh-fairy-theme="light"] [data-dsh-fairy-reasoning-slider] .re-effort-slider[data-top] .re-effort-track{animation-name:re-effort-light-breathe}
html[data-dsh-fairy-power-mode="low-power"] [data-dsh-fairy-reasoning-slider] *{animation:none!important}
`;
