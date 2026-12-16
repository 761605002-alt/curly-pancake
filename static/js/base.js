/* 屏幕宽度跨过桌面/手机分界时重新加载，确保当前布局和数据渲染状态一致。 */
(function () {
  "use strict";
  var mq = window.matchMedia("(min-width: 900px)");
  var was = mq.matches;
  function onChange(e) {
    if (e.matches !== was) {
      was = e.matches;
      window.location.reload();
    }
  }
  if (mq.addEventListener) mq.addEventListener("change", onChange);
  else if (mq.addListener) mq.addListener(onChange);
})();
