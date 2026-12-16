/* Travel Journal · 本地数据层 + 手机版界面（v5 双人共享版） */
(function () {
  "use strict";

  var DB_NAME = "tj-offline", DB_VER = 4;
  var db = null;
  var IS_DESKTOP = !!(window.matchMedia && window.matchMedia("(min-width: 900px)").matches);
  var state = { trips: [], photos: [], expenses: [], tombstones: [], files: {} };
  var urls = {};
  var curView = "home";
  var curTrip = null;
  var lbIdx = 0, lbList = [], lbScrollY = 0, lbLocked = false;

  var CATS = { transport: "交通", lodging: "住宿", food: "餐饮", tickets: "门票活动", shopping: "购物", other: "其他" };
  var SUBCATS = { transport:["飞机","火车","地铁","公交","打车","租车","加油","船/渡轮"], lodging:["酒店","民宿","青旅","其他住宿"], food:["早餐","午餐","晚餐","咖啡","零食","饮料"], tickets:["景点","博物馆","演出","体验项目"], shopping:["纪念品","衣物","日用品","特产"], other:["通讯","保险","签证","手续费","其他"] };
  var PAYMENTS = {cash:"现金",credit:"信用卡",debit:"借记卡",mobile:"移动支付",other:"其他"};
  var CUR_SYMBOLS = { CNY: "¥", JPY: "JP¥", USD: "$", EUR: "€", GBP: "£", HKD: "HK$", TWD: "NT$", KRW: "₩", THB: "฿", SGD: "S$", MYR: "RM", AUD: "A$", NZD: "NZ$" };

  function $(s) { return document.querySelector(s); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function hex32() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "");
    var s = "";
    for (var i = 0; i < 32; i++) s += "0123456789abcdef"[Math.floor(Math.random() * 16)];
    return s;
  }
  var now = function () { return Date.now(); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- IndexedDB ---------- */
  function openDB() {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open(DB_NAME, DB_VER);
      rq.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains("trips")) d.createObjectStore("trips", { keyPath: "uuid" });
        if (!d.objectStoreNames.contains("photos")) d.createObjectStore("photos", { keyPath: "uuid" });
        if (!d.objectStoreNames.contains("expenses")) d.createObjectStore("expenses", { keyPath: "uuid" });
        if (!d.objectStoreNames.contains("files")) d.createObjectStore("files", { keyPath: "name" });
        if (!d.objectStoreNames.contains("tombstones")) d.createObjectStore("tombstones", { keyPath: "uuid" });
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv", { keyPath: "k" });
      };
      rq.onsuccess = function (e) { res(e.target.result); };
      rq.onerror = function (e) { rej(e.target.error); };
    });
  }
  function all(store) {
    return new Promise(function (res, rej) {
      var rq = db.transaction(store).objectStore(store).getAll();
      rq.onsuccess = function () { res(rq.result || []); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function put(store, val) {
    return new Promise(function (res, rej) {
      var rq = db.transaction(store, "readwrite").objectStore(store).put(val);
      rq.onsuccess = function () { res(); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function del(store, key) {
    return new Promise(function (res, rej) {
      var rq = db.transaction(store, "readwrite").objectStore(store).delete(key);
      rq.onsuccess = function () { res(); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function kvGet(k) {
    return new Promise(function (res) {
      var rq = db.transaction("kv").objectStore("kv").get(k);
      rq.onsuccess = function () { res(rq.result ? rq.result.v : null); };
      rq.onerror = function () { res(null); };
    });
  }
  function kvSet(k, v) { return put("kv", { k: k, v: v }); }

  /* ---------- 数据装载与保存 ---------- */
  function fileURL(name) {
    var f = state.files[name];
    if (!f) return "";
    if (!urls[name]) urls[name] = URL.createObjectURL(f.blob);
    return urls[name];
  }
  function rememberFile(name, blob, mime) {
    if (!name) return "";
    state.files[name] = { name: name, blob: blob, mime: mime || "image/jpeg" };
    return name;
  }
  function revokeFile(name) {
    if (urls[name]) { URL.revokeObjectURL(urls[name]); delete urls[name]; }
    if (name) delete state.files[name];
  }
  function setImg(img, src, errClass) {
    img.loading = "lazy";
    img.decoding = "async";
    img.onerror = function () {
      var p = img.parentNode;
      if (!p) return;
      var d = document.createElement("div");
      d.className = errClass || "img-err";
      d.textContent = "✳";
      p.replaceChild(d, img);
    };
    if (src) img.src = src;
    return img;
  }
  function byUuid(list, u) { return list.find(function (x) { return x.uuid === u; }); }
  function recTime(record) {
    if (!record) return 0;
    var value = Number(record.t != null ? record.t : record.revision_ms);
    return isFinite(value) ? value : 0;
  }
  function photoSortValue(photo) {
    if (!photo || photo.sort_order == null) return null;
    var value = Number(photo.sort_order);
    return isFinite(value) ? value : null;
  }
  function photoLess(a, b) {
    var oa = photoSortValue(a), ob = photoSortValue(b);
    if (oa === null) oa = Infinity;
    if (ob === null) ob = Infinity;
    if (oa !== ob) return oa < ob ? -1 : 1;
    var ta = recTime(a), tb = recTime(b);
    if (ta !== tb) return tb - ta;
    return String(a.uuid).localeCompare(String(b.uuid));
  }
  function orderedPhotos(tripUuid) {
    return state.photos.filter(function (p) { return p.trip_uuid === tripUuid; }).sort(photoLess);
  }
  function fillPhotoSortOrder(photos) {
    var changed = [];
    var groups = {};
    (photos || []).forEach(function (p) {
      var key = p.trip_uuid || "";
      (groups[key] = groups[key] || []).push(p);
    });
    Object.keys(groups).forEach(function (key) {
      var rows = groups[key];
      rows.sort(photoLess).forEach(function (p, i) {
        if (photoSortValue(p) !== i) {
          p.sort_order = i;
          changed.push(p);
        }
      });
    });
    return changed;
  }

  async function loadAll() {
    state.trips = await all("trips");
    state.photos = await all("photos");
    state.expenses = await all("expenses") || [];
    state.tombstones = await all("tombstones") || [];
    var files = await all("files");
    state.files = {};
    files.forEach(function (f) { state.files[f.name] = f; });
    var reordered = fillPhotoSortOrder(state.photos);
    for (var i = 0; i < reordered.length; i++) await put("photos", reordered[i]);
    sortTrips();
  }
  function sortTrips() {
    state.trips.sort(function (a, b) {
      return String(b.start_date || "").localeCompare(String(a.start_date || ""));
    });
  }
  function days(t) {
    if (t.start_date && t.end_date) {
      var s = new Date(t.start_date), e = new Date(t.end_date);
      return Math.round((e - s) / 86400000) + 1;
    }
    return null;
  }
  function fmtDate(d) {
    if (!d) return "日期未定";
    return d.slice(0, 4) + "." + d.slice(5, 7) + "." + d.slice(8, 10);
  }
  function photoCount(uuid) {
    return state.photos.filter(function (p) { return p.trip_uuid === uuid; }).length;
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function money(minor, cur) {
    var n = Number(minor) || 0;
    var sym = CUR_SYMBOLS[cur] || "¥";
    var parts = Math.abs(n / 100).toFixed(2).split(".");
    var intpart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (n < 0 ? "-" : "") + sym + intpart + "." + parts[1];
  }
  function parseMinor(text) {
    var s = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    var p = s.split(".");
    return parseInt(p[0], 10) * 100 + parseInt(((p[1] || "") + "00").slice(0, 2), 10);
  }
  function expensesOf(tripUuid) {
    return state.expenses.filter(function (e) { return e.trip_uuid === tripUuid; });
  }
  function sortExpenses(list) {
    return list.slice().sort(function (a, b) {
      var d = String(b.spent_on || "").localeCompare(String(a.spent_on || ""));
      if (d) return d;
      return (b.t || 0) - (a.t || 0);
    });
  }
  function sumExpenses(tripUuid) {
    return expensesOf(tripUuid).reduce(function (s, e) { return s + (Number(e.amount_minor) || 0); }, 0);
  }
  function defaultTripUuid() {
    var td = todayStr();
    var going = state.trips.find(function (t) {
      return t.start_date && t.end_date && t.start_date <= td && td <= t.end_date;
    });
    if (going) return going.uuid;
    return state.trips.length ? state.trips[0].uuid : null;
  }

  /* ---------- 视图渲染 ---------- */
  function show(v) {
    curView = v;
    ["home", "trips", "detail", "form", "map", "settings"].forEach(function (n) {
      $("#v-" + n).hidden = (n !== v);
    });
    document.querySelectorAll(".tabs a").forEach(function (a) {
      a.classList.toggle("on", a.dataset.v === v);
    });
    var fab = $("#fabExpense");
    if (fab) fab.hidden = !(v === "home" || v === "trips");
    document.body.classList.toggle("has-fab", v === "home" || v === "trips");
    window.scrollTo(0, 0);
    if (v === "home") renderHome();
    if (v === "trips") renderTrips();
    if (v === "map") renderMap();
    if (v === "settings") renderSettings();
  }

  function tripCard(t) {
    var a = el("a", "card");
    a.href = "#";
    var cover = el("div", "cover");
    var u = fileURL(t.cover);
    if (u) { cover.appendChild(setImg(el("img"), u, "ph")); }
    else cover.appendChild(el("div", "ph", "✳"));
    cover.appendChild(el("div", "shade"));
    cover.appendChild(el("span", "n", photoCount(t.uuid) + " 张"));
    cover.appendChild(el("span", "shared-tag" + (t.shared === false ? " private" : ""), t.shared === false ? "仅自己" : "共享"));
    var lab = el("div", "label");
    var kick = [t.country, t.city, t.start_date ? t.start_date.slice(0, 4) : ""].filter(Boolean).join(" · ");
    lab.appendChild(el("p", "k", kick || "TRAVEL JOURNAL"));
    lab.appendChild(el("h3", "", t.title));
    var meta = fmtDate(t.start_date) + (t.end_date && t.end_date !== t.start_date ? " — " + t.end_date.slice(5, 7) + "." + t.end_date.slice(8, 10) : "");
    var d = days(t);
    if (d) meta += " · " + d + " 天";
    lab.appendChild(el("p", "m", meta));
    cover.appendChild(lab);
    a.appendChild(cover);
    if (t.summary) a.appendChild(el("p", "foot", t.summary));
    var spent = sumExpenses(t.uuid);
    if (spent > 0 || (t.budget_minor && t.budget_minor > 0)) {
      a.appendChild(el("p", "foot ledger-foot", "已花 " + money(spent, t.currency || "CNY") +
        (t.budget_minor && t.budget_minor > 0 ? " / 预算 " + money(t.budget_minor, t.currency || "CNY") : "")));
    }
    a.addEventListener("click", function (e) { e.preventDefault(); openDetail(t.uuid); });
    return a;
  }

  function renderHome() {
    var v = $("#v-home");
    v.innerHTML = "";
    var hero = el("section", "hero-card");
    var hi = el("div", "h-inner");
    hi.appendChild(el("p", "eyebrow", "A LITTLE JOURNEY, A LOT OF MEMORIES"));
    var h1 = el("h1"); h1.innerHTML = "世界很大，<em>继续出发</em>。";
    hi.appendChild(h1);
    hi.appendChild(el("p", "", "把走过的每一段路，变成值得珍藏的记忆。"));
    hero.appendChild(hi);
    v.appendChild(hero);

    var stats = el("div", "stats");
    [["已记录旅程", state.trips.length], ["探索过的城市", new Set(state.trips.map(function (t) { return t.city; }).filter(Boolean)).size], ["收藏的照片", state.photos.length]].forEach(function (s) {
      var d = el("div", "stat");
      d.appendChild(el("b", "", String(s[1])));
      d.appendChild(el("span", "", s[0]));
      stats.appendChild(d);
    });
    v.appendChild(stats);

    var head = el("div", "sec-head");
    head.appendChild(el("h2", "", "最近的旅行"));
    var more = el("a", ""); more.href = "#"; more.textContent = "查看全部 →";
    more.addEventListener("click", function (e) { e.preventDefault(); show("trips"); });
    head.appendChild(more);
    v.appendChild(head);

    if (!state.trips.length) {
      var emp = el("div", "empty");
      emp.appendChild(el("div", "x", "✳"));
      emp.appendChild(el("h3", "", "你的第一段旅程"));
      emp.appendChild(el("p", "", "添加旅行名称、目的地和照片，开始记录。"));
      var b = el("button", "gold", "＋ 创建第一段旅行");
      b.addEventListener("click", function () { openForm(null); });
      emp.appendChild(b);
      v.appendChild(emp);
    } else {
      state.trips.slice(0, 6).forEach(function (t) { v.appendChild(tripCard(t)); });
    }
  }

  function renderTrips() {
    var v = $("#v-trips");
    v.innerHTML = "";
    var q = kvGetSync("q") || "";
    var search = el("form", "search");
    var input = el("input"); input.placeholder = "搜索旅行、城市或国家"; input.value = q;
    var btn = el("button", "", "搜索");
    search.appendChild(input); search.appendChild(btn);
    search.addEventListener("submit", function (e) {
      e.preventDefault();
      kvSet("q", input.value.trim());
      renderTrips();
    });
    v.appendChild(search);
    var list = state.trips.filter(function (t) {
      if (!q) return true;
      var hay = (t.title + " " + t.city + " " + t.country).toLowerCase();
      return hay.indexOf(q.toLowerCase()) >= 0;
    });
    if (!list.length) {
      var emp = el("div", "empty");
      emp.appendChild(el("div", "x", "✳"));
      emp.appendChild(el("h3", "", q ? "没有找到相关旅行" : "还没有旅行记录"));
      emp.appendChild(el("p", "", "换个关键词，或创建新的旅行。"));
      v.appendChild(emp);
    }
    list.forEach(function (t) { v.appendChild(tripCard(t)); });
  }

  function openDetail(uuid, scrollLedger, preserveScroll) {
    curTrip = uuid;
    var t = byUuid(state.trips, uuid);
    if (!t) { show("home"); return; }
    var v = $("#v-detail");
    v.innerHTML = "";
    var cover = el("section", "dcover");
    var u = fileURL(t.cover);
    if (u) { cover.appendChild(setImg(el("img"), u, "ph")); }
    else cover.appendChild(el("div", "ph", "✳"));
    cover.appendChild(el("div", "shade"));
    var inner = el("div", "inner");
    inner.appendChild(el("p", "k", [t.country, t.city].filter(Boolean).join(" · ") || "TRAVEL JOURNAL"));
    inner.appendChild(el("h1", "", t.title));
    var meta = fmtDate(t.start_date) + (t.end_date && t.end_date !== t.start_date ? " — " + t.end_date.slice(5, 7) + "." + t.end_date.slice(8, 10) : "");
    var d = days(t);
    if (d) meta += " · " + d + " 天";
    meta += " · " + (t.shared === false ? "仅自己" : "共享");
    inner.appendChild(el("p", "chips", meta));
    cover.appendChild(inner);
    v.appendChild(cover);

    var back = el("a", "back", "‹ 返回"); back.href = "#";
    back.addEventListener("click", function (e) { e.preventDefault(); show("trips"); });
    v.appendChild(back);

    var block1 = el("section", "block");
    block1.appendChild(el("h2", "", "关于这段旅程"));
    block1.appendChild(el("p", "story", t.notes || t.summary || "这段旅程的故事，还等待你亲自写下。"));
    v.appendChild(block1);
    v.appendChild(buildLedgerBlock(t));

    var phs = orderedPhotos(uuid);
    var block2 = el("section", "block");
    block2.appendChild(el("h2", "", "旅行照片 · " + phs.length + " 张"));
    if (phs.length) {
      var grid = el("div", "grid");
      phs.forEach(function (p, i) {
        var fig = el("figure");
        var img = setImg(el("img"), fileURL(p.filename), "img-err");
        img.alt = p.caption || "";
        img.addEventListener("click", function () { openLightbox(phs, i); });
        fig.appendChild(img);
        var moves = el("div", "photo-moves");
        var upBtn = el("button", "", "↑");
        upBtn.type = "button"; upBtn.title = "照片前移"; upBtn.setAttribute("aria-label", "照片前移");
        upBtn.disabled = (i === 0);
        upBtn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); movePhoto(p, -1); });
        var downBtn = el("button", "", "↓");
        downBtn.type = "button"; downBtn.title = "照片后移"; downBtn.setAttribute("aria-label", "照片后移");
        downBtn.disabled = (i === phs.length - 1);
        downBtn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); movePhoto(p, 1); });
        moves.appendChild(upBtn); moves.appendChild(downBtn);
        fig.appendChild(moves);
        var x = el("button", "x", "×");
        x.addEventListener("click", function () { removePhoto(p); });
        fig.appendChild(x);
        if (p.caption) fig.appendChild(el("figcaption", "", p.caption));
        grid.appendChild(fig);
      });
      block2.appendChild(grid);
    }
    var up = el("div", "up");
    var lab = el("label", "file", "＋ 选择照片");
    var fi = el("input"); fi.type = "file"; fi.accept = "image/*"; fi.multiple = true;
    lab.appendChild(fi);
    up.appendChild(lab);
    var ub = el("button", "", "上传");
    ub.addEventListener("click", function () { addPhotos(fi, t); });
    up.appendChild(ub);
    block2.appendChild(up);
    v.appendChild(block2);

    var block3 = el("section", "block");
    block3.appendChild(el("h2", "", "旅行概况"));
    var facts = el("dl", "facts");
    [["目的地", (t.city || "未填写") + (t.country ? "，" + t.country : "")],
     ["开始日期", t.start_date || "未填写"], ["结束日期", t.end_date || "未填写"]].forEach(function (f) {
      facts.appendChild(el("dt", "", f[0]));
      facts.appendChild(el("dd", "", f[1]));
    });
    if (d) { facts.appendChild(el("dt", "", "旅行天数")); facts.appendChild(el("dd", "", d + " 天")); }
    block3.appendChild(facts);
    var acts = el("div", "acts");
    var edit = el("button", "ghost", "编辑档案");
    edit.addEventListener("click", function () { openForm(t); });
    var del = el("button", "danger", "删除");
    del.addEventListener("click", function () {
      if (confirm("确定删除这段旅行及其照片吗？此操作无法撤销。")) {
        removeTrip(t);
      }
    });
    acts.appendChild(edit); acts.appendChild(del);
    block3.appendChild(acts);
    v.appendChild(block3);

    show("detail");
    if (typeof preserveScroll === "number") {
      window.scrollTo(0, preserveScroll);
      requestAnimationFrame(function () { window.scrollTo(0, preserveScroll); });
    }
    if (scrollLedger) {
      setTimeout(function () {
        var lg = document.getElementById("offLedger");
        if (lg) lg.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }

  function openForm(trip) {
    var v = $("#v-form");
    v.innerHTML = "";
    v.appendChild(el("h2", "", trip ? "编辑旅行" : "记录新旅程"));
    var form = el("form", "form");
    var fields = [
      ["title", "旅行名称 *", "text", trip ? trip.title : "", "例如：乌兰察布 · 草原与火山"],
      ["city", "城市 / 地区", "text", trip ? trip.city : "", "例如：乌兰察布"],
      ["country", "国家 / 地区", "text", trip ? trip.country : "", "例如：中国"],
      ["start_date", "开始日期", "date", trip ? trip.start_date : ""],
      ["end_date", "结束日期", "date", trip ? trip.end_date : ""],
      ["summary", "一句话简介", "text", trip ? trip.summary : "", "用一句话描述这段旅程……"],
      ["notes", "旅行笔记", "text", trip ? trip.notes : "", "那些值得记住的瞬间……"]
    ];
    var rowWrap = null;
    fields.forEach(function (f) {
      var lab = el("label");
      if (f[2] === "date") {
        if (!rowWrap) { rowWrap = el("div", "row"); form.appendChild(rowWrap); }
      } else {
        if (rowWrap) { rowWrap = null; }
      }
      var cap = el("span");
      if (f[1].indexOf("*") >= 0) cap.innerHTML = "旅行名称 <b>*</b>";
      else cap.textContent = f[1];
      lab.appendChild(cap);
      var input = el(f[2] === "text" && (f[0] === "notes" || f[0] === "summary") ? "textarea" : "input");
      input.name = f[0];
      if (f[2] === "date") input.type = "date";
      input.value = f[3];
      input.placeholder = f[4] || "";
      lab.appendChild(input);
      if (f[2] === "date") rowWrap.appendChild(lab); else form.appendChild(lab);
    });
    var moneyRow = el("div", "row");
    var budgetLab = el("label");
    budgetLab.appendChild(el("span", "", "旅行预算（可选）"));
    var budgetInput = el("input");
    budgetInput.name = "budget";
    budgetInput.type = "number"; budgetInput.step = "0.01"; budgetInput.min = "0";
    budgetInput.inputMode = "decimal"; budgetInput.placeholder = "例如 5000";
    budgetInput.value = trip && trip.budget_minor != null ? (Number(trip.budget_minor) / 100).toFixed(2) : "";
    budgetLab.appendChild(budgetInput);
    var curLab = el("label");
    curLab.appendChild(el("span", "", "结算币种"));
    var curSel = el("select"); curSel.name = "currency";
    Object.keys(CUR_SYMBOLS).forEach(function (code) {
      var o = el("option"); o.value = code; o.textContent = code + " " + CUR_SYMBOLS[code];
      if (((trip && trip.currency) || "CNY") === code) o.selected = true;
      curSel.appendChild(o);
    });
    curLab.appendChild(curSel);
    moneyRow.appendChild(budgetLab); moneyRow.appendChild(curLab);
    form.appendChild(moneyRow);

    var coverLab = el("label");
    coverLab.appendChild(el("span", "", "旅行封面（可选）"));
    var cf = el("input"); cf.type = "file"; cf.accept = "image/*"; cf.hidden = true;
    var coverRow = el("div", "cover-row");
    var coverBtn = el("span", "cover-btn", trip && trip.cover ? "更换封面" : "＋ 选择封面");
    var coverName = el("span", "cover-name", trip && trip.cover ? "已有封面" : "未选择文件");
    coverRow.appendChild(coverBtn); coverRow.appendChild(coverName); coverRow.appendChild(cf);
    cf.addEventListener("change", function () {
      if (cf.files && cf.files[0]) {
        coverName.textContent = cf.files[0].name;
        coverBtn.textContent = "重新选择";
      } else {
        coverName.textContent = trip && trip.cover ? "已有封面" : "未选择文件";
        coverBtn.textContent = trip && trip.cover ? "更换封面" : "＋ 选择封面";
      }
    });
    coverLab.appendChild(coverRow);
    form.appendChild(coverLab);

    var shareLab = el("label", "checkrow");
    var shareInput = el("input");
    shareInput.type = "checkbox";
    shareInput.name = "shared";
    shareInput.checked = trip ? trip.shared !== false : true;
    shareLab.appendChild(shareInput);
    shareLab.appendChild(document.createTextNode("与对象共享这段旅行"));
    form.appendChild(shareLab);

    var row = el("div", "row");
    var cancel = el("button", "ghost2", "取消");
    cancel.type = "button";
    cancel.addEventListener("click", function () { show(trip ? "detail" : "home"); });
    var save = el("button", "big", "保存旅行档案");
    row.appendChild(cancel); row.appendChild(save);
    form.appendChild(row);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var btxt = String(fd.get("budget") || "").trim();
      var budgetMinor = null;
      if (btxt) {
        budgetMinor = parseMinor(btxt);
        if (budgetMinor === null) { alert("预算格式不正确（请输入数字，最多两位小数）"); return; }
        if (budgetMinor === 0) budgetMinor = null;
      }
      var rec = {
        uuid: trip ? trip.uuid : hex32(),
        title: fd.get("title") || "未命名旅程",
        city: fd.get("city") || "",
        country: fd.get("country") || "",
        start_date: fd.get("start_date") || null,
        end_date: fd.get("end_date") || null,
        summary: fd.get("summary") || "",
        notes: fd.get("notes") || "",
        cover: trip ? trip.cover : null,
        latitude: trip ? trip.latitude : null,
        longitude: trip ? trip.longitude : null,
        currency: fd.get("currency") || "CNY",
        budget_minor: budgetMinor,
        shared: !!shareInput.checked,
        t: now()
      };
      saveRecord(rec, cf.files[0]).then(function () {
        openDetail(rec.uuid);
      });
    });
    v.appendChild(form);
    show("form");
  }

  /* ---------- 旅行账单 ---------- */
  function openExpenseForm(expense, tripUuid) {
    var returnView = curView;
    if (!state.trips.length) {
      alert("请先创建一段旅行，再开始记账。");
      openForm(null);
      return;
    }
    var v = $("#v-form");
    v.innerHTML = "";
    v.appendChild(el("h2", "", expense ? "编辑花费" : "记一笔"));
    var form = el("form", "form");

    var tripLab = el("label");
    tripLab.appendChild(el("span", "", "行程"));
    var tripSel = el("select"); tripSel.name = "trip_uuid";
    state.trips.forEach(function (t) {
      var o = el("option"); o.value = t.uuid; o.textContent = t.title;
      o.setAttribute("data-currency", t.currency || "CNY");
      tripSel.appendChild(o);
    });
    tripSel.value = (expense && expense.trip_uuid) || tripUuid || defaultTripUuid() || state.trips[0].uuid;
    tripLab.appendChild(tripSel);
    form.appendChild(tripLab);

    var amtLab = el("label");
    amtLab.appendChild(el("span", "", "金额 *"));
    var amtInput = el("input");
    amtInput.type = "number"; amtInput.step = "0.01"; amtInput.min = "0";
    amtInput.inputMode = "decimal"; amtInput.className = "amount-input";
    amtInput.placeholder = "例如 58"; amtInput.required = true;
    if (expense) amtInput.value = ((Number(expense.amount_minor) || 0) / 100).toFixed(2);
    amtLab.appendChild(amtInput);
    form.appendChild(amtLab);

    var chosen = expense && CATS[expense.category] ? expense.category : "food";
    var catLabel = el("div", "ctlabel");
    catLabel.appendChild(el("span", "", "分类"));
    var catWrap = el("div", "catpick");
    Object.keys(CATS).forEach(function (k) {
      var b = el("button", "catbtn" + (k === chosen ? " on" : ""), CATS[k]);
      b.type = "button";
      b.addEventListener("click", function () {
        chosen = k;
        Array.prototype.forEach.call(catWrap.children, function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        fillSubcats(k, subSel.value);
      });
      catWrap.appendChild(b);
    });
    catLabel.appendChild(catWrap);
    form.appendChild(catLabel);

    var dateLab = el("label");
    dateLab.appendChild(el("span", "", "日期"));
    var dateInput = el("input"); dateInput.type = "date";
    dateInput.value = (expense && expense.spent_on) || todayStr();
    dateLab.appendChild(dateInput);
    form.appendChild(dateLab);

    var titleLab = el("label");
    titleLab.appendChild(el("span", "", "名称（可选）"));
    var titleInput = el("input");
    titleInput.type = "text"; titleInput.maxLength = 100;
    titleInput.placeholder = "例如：午餐（可以不填）";
    if (expense) titleInput.value = expense.title || "";
    titleLab.appendChild(titleInput);
    form.appendChild(titleLab);

    var noteLab = el("label");
    noteLab.appendChild(el("span", "", "备注（可选）"));
    var noteInput = el("input");
    noteInput.type = "text"; noteInput.maxLength = 500;
    noteInput.placeholder = "和谁、为什么……";
    if (expense) noteInput.value = expense.note || "";
    noteLab.appendChild(noteInput);
    form.appendChild(noteLab);

    function addTextField(labelText, value, placeholder, type, step) {
      var lab = el("label"); lab.appendChild(el("span", "", labelText));
      var inp = el("input"); inp.type = type || "text"; inp.value = value || ""; inp.placeholder = placeholder || "";
      if (step) inp.step = step;
      lab.appendChild(inp); form.appendChild(lab); return inp;
    }
    var subLab = el("label"); subLab.appendChild(el("span", "", "细分类别（可选）"));
    var subSel = el("select");
    subLab.appendChild(subSel); form.appendChild(subLab);
    function fillSubcats(cat, current) {
      var items = SUBCATS[cat] || [];
      subSel.innerHTML = "";
      var blank = el("option", "", "不细分"); blank.value = ""; subSel.appendChild(blank);
      items.forEach(function (item) {
        var o = el("option", "", item); o.value = item; subSel.appendChild(o);
      });
      if (current && items.indexOf(current) >= 0) subSel.value = current;
    }
    fillSubcats(chosen, expense && expense.subcategory);
    var payLab = el("label"); payLab.appendChild(el("span", "", "支付方式（可选）"));
    var payInput = el("select");
    var blankPay = el("option", "", "暂不填写"); blankPay.value = ""; payInput.appendChild(blankPay);
    Object.keys(PAYMENTS).forEach(function(k){ var o=el("option","",PAYMENTS[k]); o.value=k; payInput.appendChild(o); });
    payInput.value = (expense && expense.payment_method) || ""; payLab.appendChild(payInput); form.appendChild(payLab);
    var rateInput = addTextField("人民币参考汇率（1 外币 = 多少 CNY）", expense && expense.cny_rate, "例如日元 0.048；留空不换算", "number", "0.000001");
    rateInput.min = "0.000001";
    var rateLab = rateInput.parentNode;
    function selectedTripCurrency() {
      var o = tripSel.options[tripSel.selectedIndex];
      return (o && o.getAttribute("data-currency")) || "CNY";
    }
    function syncRateField() {
      var show = selectedTripCurrency() !== "CNY";
      rateLab.hidden = !show;
      rateInput.disabled = !show;
      if (!show) rateInput.value = "";
    }
    syncRateField();
    tripSel.addEventListener("change", syncRateField);

    var row = el("div", "row");
    var cancel = el("button", "ghost2", "取消");
    cancel.type = "button";
    cancel.addEventListener("click", function () {
      if (returnView === "detail" && curTrip) openDetail(curTrip);
      else if (returnView === "trips" || returnView === "home" || returnView === "map") show(returnView);
      else show("home");
    });
    var save = el("button", "big", expense ? "保存修改" : "保存这笔花费");
    row.appendChild(cancel); row.appendChild(save);
    form.appendChild(row);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var amt = parseMinor(amtInput.value);
      if (amt === null || amt <= 0) {
        alert("请输入正确的金额（数字，最多两位小数，且大于 0）。");
        amtInput.focus();
        return;
      }
      var day = dateInput.value || todayStr();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) { alert("日期格式不正确。"); return; }
      var fxRate = (selectedTripCurrency() !== "CNY" && rateInput.value.trim()) ? Number(rateInput.value) : null;
      if (selectedTripCurrency() !== "CNY" && fxRate !== null && (!Number.isFinite(fxRate) || fxRate <= 0 || fxRate > 1000000)) {
        alert("请输入大于 0 的有效人民币参考汇率。"); rateInput.focus(); return;
      }
      var rec = {
        uuid: expense ? expense.uuid : hex32(),
        trip_uuid: tripSel.value,
        title: titleInput.value.trim() || CATS[chosen],
        category: chosen,
        amount_minor: amt,
        spent_on: day,
        note: noteInput.value.trim(),
        subcategory: subSel.value,
        payment_method: payInput.value,
        cny_rate: fxRate,
        cny_minor: fxRate !== null ? Math.round(amt * fxRate) : null,
        t: now()
      };
      dataSaveExpense(rec).then(function () {
        openDetail(rec.trip_uuid, true);
      }).catch(storageError);
    });
    v.appendChild(form);
    show("form");
    setTimeout(function () { try { amtInput.focus(); } catch (err) {} }, 60);
  }

  function buildLedgerBlock(t) {
    var cur = t.currency || "CNY";
    var exps = sortExpenses(expensesOf(t.uuid));
    var total = exps.reduce(function (s, e) { return s + (Number(e.amount_minor) || 0); }, 0);
    var block = el("section", "block ledger");
    block.id = "offLedger";

    var head = el("div", "ledger-head");
    head.appendChild(el("h2", "", "旅行账单"));
    var add = el("button", "add-exp", "＋ 记一笔");
    add.addEventListener("click", function () { openExpenseForm(null, t.uuid); });
    head.appendChild(add);
    block.appendChild(head);

    var sum = el("div", "ledger-sum");
    var tl = el("div", "ledger-total-line");
    tl.appendChild(el("span", "ledger-cap", "已花 · " + cur));
    tl.appendChild(el("b", "", money(total, cur)));
    sum.appendChild(tl);

    if (t.budget_minor != null && Number(t.budget_minor) > 0) {
      var budget = Number(t.budget_minor);
      var over = total > budget;
      var meta = el("div", "ledger-meta");
      meta.appendChild(el("span", "", "预算 " + money(budget, cur)));
      meta.appendChild(el("span", over ? "over" : "", over ? "超支 " + money(total - budget, cur) : "剩余 " + money(budget - total, cur)));
      sum.appendChild(meta);
      var bar = el("div", "lbar");
      var fill = el("i", over ? "over" : "");
      fill.style.width = Math.min(100, Math.round(total * 100 / budget)) + "%";
      bar.appendChild(fill);
      sum.appendChild(bar);
    } else {
      var nb = el("div", "ledger-nobudget");
      nb.appendChild(el("span", "", "未设置预算"));
      var setb = el("button", "linkbtn", "设置预算");
      setb.addEventListener("click", function () { openForm(t); });
      nb.appendChild(setb);
      sum.appendChild(nb);
    }
    block.appendChild(sum);

    var cats = {};
    exps.forEach(function (e) {
      var k = CATS[e.category] ? e.category : "other";
      cats[k] = (cats[k] || 0) + (Number(e.amount_minor) || 0);
    });
    var catKeys = Object.keys(cats).filter(function (k) { return cats[k] > 0; })
      .sort(function (a, b) { return cats[b] - cats[a]; });
    if (catKeys.length) {
      var cw = el("div", "lcat-wrap");
      catKeys.forEach(function (k) {
        var row = el("div", "lcat c-" + k);
        row.appendChild(el("span", "lcat-name", CATS[k] || "其他"));
        var b = el("span", "lcat-bar");
        var f = el("i");
        f.style.width = (total ? Math.round(cats[k] * 100 / total) : 0) + "%";
        b.appendChild(f);
        row.appendChild(b);
        row.appendChild(el("span", "lcat-amt", money(cats[k], cur)));
        cw.appendChild(row);
      });
      block.appendChild(cw);
    }

    if (!exps.length) {
      block.appendChild(el("p", "note", "还没有账单。点「＋ 记一笔」开始记录。"));
      return block;
    }
    var groups = [];
    exps.forEach(function (e) {
      var day = e.spent_on || "未填日期";
      if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day: day, items: [], total: 0 });
      groups[groups.length - 1].items.push(e);
      groups[groups.length - 1].total += Number(e.amount_minor) || 0;
    });
    var list = el("div", "lexp-list");
    groups.forEach(function (g) {
      var dayBox = el("div", "lday");
      var dh = el("div", "lday-head");
      dh.appendChild(el("span", "", g.day));
      dh.appendChild(el("b", "", money(g.total, cur)));
      dayBox.appendChild(dh);
      g.items.forEach(function (e) {
        var item = el("div", "lexp");
        var main = el("div", "lexp-main");
        main.appendChild(el("span", "lexp-cat c-" + (CATS[e.category] ? e.category : "other"), CATS[e.category] || "其他"));
        main.appendChild(el("span", "lexp-title", e.title || CATS[e.category] || "其他"));
        if (e.note) main.appendChild(el("span", "lexp-note", e.note));
        item.appendChild(main);
        if (e.subcategory) main.appendChild(el("span", "lexp-note", e.subcategory));
        if (e.payment_method && PAYMENTS[e.payment_method]) main.appendChild(el("span", "lexp-note", PAYMENTS[e.payment_method]));
        item.appendChild(el("strong", "lexp-amt", money(e.amount_minor, cur) +
          (cur !== "CNY" && e.cny_minor != null ? "\n≈ " + money(e.cny_minor, "CNY") : "")));
        var edit = el("button", "lexp-btn", "改");
        edit.addEventListener("click", function () { openExpenseForm(e, t.uuid); });
        item.appendChild(edit);
        var delb = el("button", "lexp-btn danger", "删");
        delb.addEventListener("click", function () { removeExpense(e); });
        item.appendChild(delb);
        dayBox.appendChild(item);
      });
      list.appendChild(dayBox);
    });
    block.appendChild(list);
    return block;
  }

  function removeExpense(e) {
    if (!confirm("删除这笔花费？")) return;
    dataRemoveExpense(e).then(function () { openDetail(e.trip_uuid, true); }).catch(storageError);
  }

  /* ---------- 足迹地图 ---------- */
  var offMap = null, offSel = null;
  var TILE_SOURCES = [
    { url: "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}", maxZoom: 18, subdomains: "1234", attribution: "&copy; 高德地图" },
    { url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", maxZoom: 19, attribution: "&copy; OpenStreetMap" }
  ];
  function tiles(map) {
    var idx = 0, err = 0, layer = null;
    function build() {
      var src = TILE_SOURCES[idx];
      layer = L.tileLayer(src.url, src).addTo(map);
      layer.on("tileerror", function () {
        err++;
        if (err >= 8 && idx < TILE_SOURCES.length - 1) {
          err = 0; idx++; map.removeLayer(layer); build();
        } else if (err >= 8) {
          showMapError(map);
        }
      });
    }
    build();
    return layer;
  }
  function showMapError(map) {
    var box = map.getContainer();
    if (!box || box.querySelector(".map-err")) return;
    var d = document.createElement("div");
    d.className = "map-err";
    d.innerHTML = '<div class="e">🗺️</div>地图暂时无法加载（需要网络）。<br>已保存的足迹和地点不会丢失，联网后重开即可。';
    box.appendChild(d);
  }
  function pin(sel) {
    return L.divIcon({ className: "", html: '<span style="display:block;width:26px;height:26px;position:relative"><span style="position:absolute;inset:0;margin:auto;width:13px;height:13px;border-radius:50%;background:' + (sel ? "#4F7488" : "#7396A6") + ';border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.35)"></span></span>', iconSize: [26, 26], iconAnchor: [13, 13] });
  }
  function renderMap() {
    var v = $("#v-map");
    if (offMap) { try { offMap.remove(); } catch (e) {} offMap = null; }
    offSel = null;
    v.innerHTML = "";
    v.appendChild(el("h2", "", "世界足迹"));
    var mapBox = el("div", "mapbox");
    mapBox.id = "offmap";
    v.appendChild(mapBox);
    var list = el("div", "maplist");
    var withC = state.trips.filter(function (t) { return t.latitude != null && t.longitude != null; });
    if (!state.trips.length) {
      v.appendChild(el("p", "note", "先创建旅行，再来点亮足迹。"));
      return;
    }
    state.trips.forEach(function (t) {
      var b = el("button", "mplace");
      if (t.latitude != null && t.longitude != null) b.dataset.c = "1";
      b.appendChild(el("span", "dot"));
      var tx = el("span");
      tx.appendChild(document.createTextNode(t.title));
      tx.appendChild(el("small", "", (t.city || "城市待标注") + " · " + fmtDate(t.start_date)));
      b.appendChild(tx);
      b.addEventListener("click", function () {
        document.querySelectorAll(".mplace").forEach(function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        offSel = t;
        if (offMap && t.latitude != null) {
          offMap.flyTo([t.latitude, t.longitude], Math.max(offMap.getZoom(), 5), { duration: 0.6 });
        }
      });
      list.appendChild(b);
    });
    v.appendChild(list);
    v.appendChild(el("p", "note", "选中一段旅行后，在下面的地图上点一下位置即可保存坐标（需要网络加载地图）。已点亮 " + withC.length + " 座城市。"));

    if (!window.L) {
      v.appendChild(el("p", "note", "地图组件未加载（离线/网络不可用）：已保存的坐标仍会保留在本地，导出备份时会一起带上。"));
      return;
    }
    offMap = L.map(mapBox).setView([30, 105], 3);
    tiles(offMap);
    var markers = {};
    withC.forEach(function (t) {
      markers[t.uuid] = L.marker([t.latitude, t.longitude], { icon: pin(false) }).addTo(offMap)
        .bindPopup(t.title + (t.city ? " · " + t.city : ""));
    });
    var pts = withC.map(function (t) { return [t.latitude, t.longitude]; });
    if (pts.length > 1) {
      L.polyline(pts, { color: "#7396A6", weight: 2, opacity: 0.55, dashArray: "5 7" }).addTo(offMap);
    }
    offMap.on("click", function (e) {
      if (!offSel) { alert("请先选择一段旅行。"); return; }
      offSel.latitude = e.latlng.lat;
      offSel.longitude = e.latlng.lng;
      offSel.t = now();
      put("trips", offSel).then(function () {
        renderMap();
        if (markers[offSel.uuid]) markers[offSel.uuid].setLatLng([offSel.latitude, offSel.longitude]);
      });
    });
  }

  function renderSettings() {
    var v = $("#v-settings");
    v.innerHTML = "";
    if (window.TJShare) {
      window.TJShare.renderMobilePanel(v);
      return;
    }
    v.appendChild(el("div", "card2", "共享组件还没有加载完成，请刷新页面后重试。"));
  }

  /* ---------- 本地 CRUD ---------- */
  function saveRecord(rec, coverFile) {
    return new Promise(function (res) {
      function finish() {
        var idx = state.trips.findIndex(function (x) { return x.uuid === rec.uuid; });
        if (idx >= 0) {
          var old = state.trips[idx];
          // 更换封面时释放旧封面的 Object URL 与文件
          if (rec.cover && old.cover && rec.cover !== old.cover) {
            revokeFile(old.cover); del("files", old.cover);
          }
          rec.cover = rec.cover || old.cover;
          rec.latitude = rec.latitude != null ? rec.latitude : old.latitude;
          rec.longitude = rec.longitude != null ? rec.longitude : old.longitude;
          state.trips[idx] = rec;
        } else state.trips.push(rec);
        put("trips", rec).then(function () { sortTrips(); res(); })
          .catch(function (e) { storageError(e); res(); });
      }
      if (coverFile) {
        var ext = (coverFile.name.split(".").pop() || "jpg").toLowerCase();
        if (["jpg", "jpeg", "png", "webp", "gif"].indexOf(ext) < 0) ext = "jpg";
        rec.cover = hex32() + "." + ext;
        put("files", { name: rec.cover, blob: coverFile, mime: coverFile.type })
          .then(function () { rememberFile(rec.cover, coverFile, coverFile.type); finish(); })
          .catch(function (e) { storageError(e); rec.cover = null; finish(); });
      } else { finish(); }
    });
  }
  function dataRemoveTrip(t) {
    var ops = [];
    state.photos.filter(function (p) { return p.trip_uuid === t.uuid; }).forEach(function (p) {
      ops.push(del("photos", p.uuid)); revokeFile(p.filename); ops.push(del("files", p.filename));
    });
    state.photos = state.photos.filter(function (p) { return p.trip_uuid !== t.uuid; });
    state.expenses.filter(function (e) { return e.trip_uuid === t.uuid; }).forEach(function (e) { ops.push(del("expenses", e.uuid)); });
    state.expenses = state.expenses.filter(function (e) { return e.trip_uuid !== t.uuid; });
    if (t.cover) { revokeFile(t.cover); ops.push(del("files", t.cover)); }
    ops.push(del("trips", t.uuid));
    state.trips = state.trips.filter(function (x) { return x.uuid !== t.uuid; });
    state.tombstones = state.tombstones.filter(function (x) { return !(x.kind === "trip" && x.uuid === t.uuid); });
    var tb = { kind: "trip", uuid: t.uuid, t: now() };
    state.tombstones.push(tb);
    ops.push(put("tombstones", tb));
    return Promise.all(ops);
  }
  function removeTrip(t) {
    dataRemoveTrip(t).then(function () { renderHome(); show("home"); }).catch(storageError);
  }
  function dataRemovePhoto(p) {
    revokeFile(p.filename);
    state.photos = state.photos.filter(function (x) { return x.uuid !== p.uuid; });
    var tb = { kind: "photo", uuid: p.uuid, t: now() };
    state.tombstones.push(tb);
    return Promise.all([del("photos", p.uuid), del("files", p.filename), put("tombstones", tb)]);
  }
  function removePhoto(p) {
    var keepScroll = window.scrollY;
    dataRemovePhoto(p).then(function () { openDetail(curTrip, false, keepScroll); }).catch(storageError);
  }
  async function preparePhotoFile(file) {
    var settings = await kvGet("settings") || {};
    if (settings.compressPhotos === false) return file;
    if (!window.createImageBitmap || !file.type || file.type.indexOf("image/") !== 0) return file;
    if (file.type === "image/gif") return file;
    var bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      var width = bitmap.width, height = bitmap.height;
      var max = 2000;
      if (Math.max(width, height) <= max && file.size <= 900 * 1024) return file;
      var scale = Math.min(1, max / Math.max(width, height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      var outType = file.type === "image/png" ? "image/png" : "image/jpeg";
      var blob = await new Promise(function (resolve) {
        canvas.toBlob(resolve, outType, outType === "image/jpeg" ? 0.85 : undefined);
      });
      if (!blob || blob.size >= file.size) return file;
      var base = String(file.name || "photo").replace(/\.[^.]+$/, "");
      return new File([blob], base + (outType === "image/png" ? ".png" : ".jpg"), { type: outType, lastModified: Date.now() });
    } catch (e) {
      return file;
    } finally {
      if (bitmap && bitmap.close) { try { bitmap.close(); } catch (e) {} }
    }
  }
  async function dataAddPhotos(files, trip, caption) {
    var nextOrder = state.photos.filter(function (p) { return p.trip_uuid === trip.uuid; }).reduce(function (max, p) {
      var value = photoSortValue(p);
      return value !== null && value > max ? value : max;
    }, -1) + 1;
    var ops = [];
    var selected = Array.prototype.slice.call(files || []);
    for (var s = 0; s < selected.length; s++) {
      var f = await preparePhotoFile(selected[s]);
      var ext = (f.name.split(".").pop() || "jpg").toLowerCase();
      if (["jpg", "jpeg", "png", "webp", "gif"].indexOf(ext) < 0) ext = "jpg";
      var name = hex32() + "." + ext;
      rememberFile(name, f, f.type);
      var rec = { uuid: hex32(), trip_uuid: trip.uuid, filename: name, caption: caption || "", sort_order: nextOrder++, t: now() };
      state.photos.push(rec);
      ops.push(put("files", { name: name, blob: f, mime: f.type }));
      ops.push(put("photos", rec));
    }
    return Promise.all(ops);
  }
  function addPhotos(input, trip) {
    var files = input.files;
    input.value = "";
    var keepScroll = window.scrollY;
    dataAddPhotos(files, trip).then(function () {
      if (curView === "detail") openDetail(trip.uuid, false, keepScroll);
    }).catch(storageError);
  }
  function dataMovePhoto(photo, direction) {
    var rows = orderedPhotos(photo.trip_uuid);
    var index = rows.findIndex(function (p) { return p.uuid === photo.uuid; });
    var target = index + direction;
    if (index < 0 || target < 0 || target >= rows.length) return Promise.resolve(false);
    var tmp = rows[index]; rows[index] = rows[target]; rows[target] = tmp;
    var stamp = now();
    var writes = [];
    rows.forEach(function (p, i) {
      if (Number(p.sort_order) !== i) {
        p.sort_order = i;
        p.t = stamp;
        writes.push(put("photos", p));
      }
    });
    return Promise.all(writes).then(function () { return true; });
  }
  function movePhoto(photo, direction) {
    var keepScroll = window.scrollY;
    dataMovePhoto(photo, direction).then(function (moved) {
      if (moved && curView === "detail") openDetail(photo.trip_uuid, false, keepScroll);
    }).catch(storageError);
  }
  function dataSaveExpense(rec) {
    return put("expenses", rec).then(function () {
      var idx = state.expenses.findIndex(function (x) { return x.uuid === rec.uuid; });
      if (idx >= 0) state.expenses[idx] = rec; else state.expenses.push(rec);
      return rec;
    });
  }
  function dataRemoveExpense(e) {
    state.expenses = state.expenses.filter(function (x) { return x.uuid !== e.uuid; });
    var tb = { kind: "expense", uuid: e.uuid, t: now() };
    state.tombstones.push(tb);
    return Promise.all([del("expenses", e.uuid), put("tombstones", tb)]);
  }
  function dataSaveTripLocation(trip, lat, lng) {
    trip.latitude = lat;
    trip.longitude = lng;
    trip.t = now();
    return saveRecord(Object.assign({}, trip), null);
  }
  function dataSetTripShared(trip, shared) {
    trip.shared = !!shared;
    trip.t = now();
    return saveRecord(Object.assign({}, trip), null);
  }
  function storageError(e) {
    var msg = (e && e.name === "QuotaExceededError")
      ? "存储空间不足：无法保存图片。请删除一些照片或旅行，或在「备份」页导出备份后清理浏览器数据。"
      : "保存失败：" + (e && e.message ? e.message : "未知错误");
    alert(msg);
  }

  /* ---------- 灯箱 ---------- */
  function openLightbox(list, i) {
    lbList = list; lbIdx = i;
    if (!lbLocked) {
      lbScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      document.documentElement.classList.add("lb-open");
      document.body.classList.add("lb-open");
      document.body.style.top = (-lbScrollY) + "px";
      lbLocked = true;
    }
    $("#lb").hidden = false;
    renderLb();
  }
  function renderLb() {
    var p = lbList[lbIdx];
    $("#lbImg").src = fileURL(p.filename);
    $("#lbCap").textContent = (p.caption || "") + "  " + (lbIdx + 1) + " / " + lbList.length;
  }
  $("#lbClose").addEventListener("click", function () {
    $("#lb").hidden = true;
    document.documentElement.classList.remove("lb-open");
    document.body.classList.remove("lb-open");
    document.body.style.top = "";
    var y = lbScrollY;
    lbLocked = false;
    window.scrollTo(0, y);
  });
  $("#lbPrev").addEventListener("click", function () { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; renderLb(); });
  $("#lbNext").addEventListener("click", function () { lbIdx = (lbIdx + 1) % lbList.length; renderLb(); });

  function kvGetSync(k) {
    var r = null;
    var rq = db.transaction("kv").objectStore("kv").get(k);
    rq.onsuccess = function () { r = rq.result ? rq.result.v : ""; };
    return r;
  }
  async function persistState() {
    for (var i = 0; i < state.trips.length; i++) await put("trips", state.trips[i]);
    for (var j = 0; j < state.photos.length; j++) await put("photos", state.photos[j]);
    for (var m = 0; m < state.expenses.length; m++) await put("expenses", state.expenses[m]);
    for (var k = 0; k < state.tombstones.length; k++) await put("tombstones", state.tombstones[k]);
  }
  function clearStore(name) {
    return new Promise(function (res, rej) {
      var rq = db.transaction(name, "readwrite").objectStore(name).clear();
      rq.onsuccess = function () { res(); };
      rq.onerror = function () { rej(rq.error); };
    });
  }

  /* ---------- 导出 / 导入 ---------- */
  function b64(blob) {
    return new Promise(function (res) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result.split(",")[1]); };
      fr.readAsDataURL(blob);
    });
  }
  async function downloadBackup(filename) {
    var files = {};
    for (var name in state.files) files[name] = { mime: state.files[name].mime || "", b64: await b64(state.files[name].blob) };
    var data = { app: "travel-journal-offline", format: "travel-journal-backup-v3", version: 3, exported: now(), trips: state.trips,
      photos: state.photos, expenses: state.expenses, tombstones: state.tombstones, files: files };
    var blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = filename || "travel-journal-offline-backup.json";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1800);
  }
  async function doExport() { await downloadBackup("travel-journal-offline-backup.json"); }
  function normalizeBackup(data) {
    var trips = Array.isArray(data.trips) ? data.trips : [];
    var photos = Array.isArray(data.photos) ? data.photos : [];
    var expenses = Array.isArray(data.expenses) ? data.expenses : [];
    var tombstones = Array.isArray(data.tombstones) ? data.tombstones : [];
    var idToUuid = {};
    var outTrips = [];
    trips.forEach(function (t) {
      if (!t || !t.uuid) return;
      var r = Object.assign({}, t);
      r.uuid = String(r.uuid);
      r.t = recTime(r) || now();
      r.shared = r.shared !== false;
      if (r.id != null) idToUuid[String(r.id)] = r.uuid;
      outTrips.push(r);
    });
    function fixRows(rows) {
      var out = [];
      rows.forEach(function (x) {
        if (!x || !x.uuid) return;
        var r = Object.assign({}, x);
        r.uuid = String(r.uuid);
        if (!r.trip_uuid && r.trip_id != null) r.trip_uuid = idToUuid[String(r.trip_id)] || null;
        if (!r.trip_uuid) return;
        r.trip_uuid = String(r.trip_uuid);
        r.t = recTime(r) || now();
        out.push(r);
      });
      return out;
    }
    var outTombstones = [];
    tombstones.forEach(function (tb) {
      if (!tb || !tb.uuid || ["trip", "photo", "expense"].indexOf(tb.kind) < 0) return;
      var r = Object.assign({}, tb);
      r.uuid = String(r.uuid);
      r.t = recTime(r) || now();
      outTombstones.push(r);
    });
    return { trips: outTrips, photos: fixRows(photos), expenses: fixRows(expenses), tombstones: outTombstones };
  }
  function decodeBackupFiles(dataFiles) {
    var files = {};
    if (!dataFiles || typeof dataFiles !== "object") return files;
    Object.keys(dataFiles).forEach(function (name) {
      var f = dataFiles[name];
      if (!f || typeof f.b64 !== "string") return;
      try {
        var bin = atob(f.b64);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        files[name] = { name: name, blob: new Blob([arr], { type: f.mime || "image/jpeg" }), mime: f.mime || "image/jpeg" };
      } catch (e) {}
    });
    return files;
  }
  function uniqueTombstones(list) {
    var map = {};
    (list || []).forEach(function (tb) {
      if (!tb || !tb.uuid || !tb.kind) return;
      var key = String(tb.uuid);
      var old = map[key];
      if (!old || recTime(tb) > recTime(old)) map[key] = tb;
    });
    return Object.keys(map).map(function (key) { return map[key]; });
  }
  function resetFileUrls() {
    Object.keys(urls).forEach(function (k) {
      try { URL.revokeObjectURL(urls[k]); } catch (e) {}
    });
    urls = {};
  }
  async function rewriteAllStores() {
    await clearStore("trips");
    await clearStore("photos");
    await clearStore("expenses");
    await clearStore("files");
    await clearStore("tombstones");
    await persistState();
    for (var name in state.files) await put("files", state.files[name]);
  }
  async function dataApplySnapshot(snapshot) {
    var trips = snapshot.trips || [];
    var photos = snapshot.photos || [];
    var expenses = snapshot.expenses || [];
    var tombstones = snapshot.tombstones || [];
    var files = snapshot.files || {};
    fillPhotoSortOrder(photos);
    await new Promise(function (resolve, reject) {
      var tx = db.transaction(["trips", "photos", "expenses", "files", "tombstones"], "readwrite");
      ["trips", "photos", "expenses", "files", "tombstones"].forEach(function (name) {
        tx.objectStore(name).clear();
      });
      trips.forEach(function (row) { tx.objectStore("trips").put(row); });
      photos.forEach(function (row) { tx.objectStore("photos").put(row); });
      expenses.forEach(function (row) { tx.objectStore("expenses").put(row); });
      Object.keys(files).forEach(function (name) { tx.objectStore("files").put(files[name]); });
      tombstones.forEach(function (row) { tx.objectStore("tombstones").put(row); });
      tx.oncomplete = resolve;
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error("写入被中止")); };
    });
    state.trips = trips;
    state.photos = photos;
    state.expenses = expenses;
    state.tombstones = tombstones;
    state.files = files;
    fillPhotoSortOrder(state.photos);
    sortTrips();
    resetFileUrls();
  }
  async function overwriteFromBackup(data) {
    var incoming = normalizeBackup(data);
    var tripSet = {};
    incoming.trips.forEach(function (t) { tripSet[t.uuid] = true; });
    state.trips = incoming.trips;
    state.photos = incoming.photos.filter(function (p) { return tripSet[p.trip_uuid]; });
    state.expenses = incoming.expenses.filter(function (e) { return tripSet[e.trip_uuid]; });
    state.tombstones = uniqueTombstones(incoming.tombstones);
    state.files = decodeBackupFiles(data.files);
    fillPhotoSortOrder(state.photos);
    sortTrips();
    resetFileUrls();
    await rewriteAllStores();
  }
  async function mergeFromBackup(data) {
    var incoming = normalizeBackup(data);
    var incomingFiles = decodeBackupFiles(data.files);
    var trips = state.trips.map(function (t) { return Object.assign({}, t); });
    var photos = state.photos.map(function (p) { return Object.assign({}, p); });
    var expenses = state.expenses.map(function (e) { return Object.assign({}, e); });
    var localTombs = state.tombstones.map(function (tb) { return Object.assign({}, tb); });
    var tombs = uniqueTombstones(localTombs.concat(incoming.tombstones));

    var deadTrip = {}, deadPhoto = {}, deadExpense = {};
    tombs.forEach(function (tb) {
      if (tb.kind === "trip") deadTrip[tb.uuid] = true;
      else if (tb.kind === "photo") deadPhoto[tb.uuid] = true;
      else if (tb.kind === "expense") deadExpense[tb.uuid] = true;
    });

    // 墓碑先生效：本地删掉的、电脑删掉的都保持删除状态。
    trips = trips.filter(function (t) { return !deadTrip[t.uuid]; });
    photos = photos.filter(function (p) { return !deadPhoto[p.uuid] && !deadTrip[p.trip_uuid]; });
    expenses = expenses.filter(function (e) { return !deadExpense[e.uuid] && !deadTrip[e.trip_uuid]; });

    // 旅行：同 UUID，只有文件里的记录更新时间更晚才覆盖本地。
    var tripMap = {};
    trips.forEach(function (t) { tripMap[t.uuid] = t; });
    incoming.trips.forEach(function (inc) {
      if (deadTrip[inc.uuid]) return;
      var old = tripMap[inc.uuid];
      if (!old) {
        trips.push(inc);
        tripMap[inc.uuid] = inc;
      } else if (recTime(inc) > recTime(old)) {
        Object.assign(old, inc);
        old.t = recTime(inc);
      }
    });
    var tripSet = {};
    trips.forEach(function (t) { tripSet[t.uuid] = true; });
    photos = photos.filter(function (p) { return tripSet[p.trip_uuid]; });
    expenses = expenses.filter(function (e) { return tripSet[e.trip_uuid]; });

    // 照片：同样按修改时间合并；排序号随照片记录一起同步。
    var photoMap = {};
    photos.forEach(function (p) { photoMap[p.uuid] = p; });
    incoming.photos.forEach(function (inc) {
      if (deadPhoto[inc.uuid] || deadTrip[inc.trip_uuid] || !tripSet[inc.trip_uuid]) return;
      var old = photoMap[inc.uuid];
      if (!old) {
        photos.push(inc);
        photoMap[inc.uuid] = inc;
      } else if (recTime(inc) > recTime(old)) {
        Object.assign(old, inc);
        old.t = recTime(inc);
      }
    });
    photos = photos.filter(function (p) { return tripSet[p.trip_uuid]; });

    // 账单
    var expenseMap = {};
    expenses.forEach(function (e) { expenseMap[e.uuid] = e; });
    incoming.expenses.forEach(function (inc) {
      if (deadExpense[inc.uuid] || deadTrip[inc.trip_uuid] || !tripSet[inc.trip_uuid]) return;
      var old = expenseMap[inc.uuid];
      if (!old) {
        expenses.push(inc);
        expenseMap[inc.uuid] = inc;
      } else if (recTime(inc) > recTime(old)) {
        Object.assign(old, inc);
        old.t = recTime(inc);
      }
    });
    expenses = expenses.filter(function (e) { return tripSet[e.trip_uuid]; });

    // 图片文件：本地已有同名文件时沿用；只保留最终仍被引用的文件。
    var files = {};
    Object.keys(state.files).forEach(function (name) { files[name] = state.files[name]; });
    Object.keys(incomingFiles).forEach(function (name) { if (!files[name]) files[name] = incomingFiles[name]; });
    var needed = {};
    trips.forEach(function (t) { if (t.cover) needed[t.cover] = true; });
    photos.forEach(function (p) { if (p.filename) needed[p.filename] = true; });
    var finalFiles = {};
    Object.keys(files).forEach(function (name) { if (needed[name]) finalFiles[name] = files[name]; });

    state.trips = trips;
    state.photos = photos;
    state.expenses = expenses;
    state.tombstones = tombs;
    state.files = finalFiles;
    fillPhotoSortOrder(state.photos);
    sortTrips();
    resetFileUrls();
    await rewriteAllStores();
  }
  function doImport(file, mode) {
    if (!file) return;
    mode = mode || "overwrite";
    var question = mode === "merge"
      ? "合并导入会把文件里的旅行、照片和账单合并到当前手机，保留两边较新的记录，并同步删除标记。系统会先自动下载当前手机数据备份，确定继续吗？"
      : "覆盖导入会清空当前手机上的全部数据（含照片）。系统会先自动下载当前数据备份，确定继续吗？";
    if (!confirm(question)) return;
    var fr = new FileReader();
    fr.onload = async function () {
      try {
        var data = JSON.parse(fr.result);
        if (!data || !Array.isArray(data.trips) || !Array.isArray(data.photos)) throw new Error("备份结构不正确");
        // 导入前先下载当前数据备份，避免误操作造成不可恢复的数据丢失。
        await downloadBackup("travel-journal-before-import-backup.json");
        if (mode === "merge") await mergeFromBackup(data);
        else await overwriteFromBackup(data);
        alert(mode === "merge"
          ? "合并完成：现在共有 " + state.trips.length + " 段旅行，" + state.photos.length + " 张照片，" + state.expenses.length + " 笔账单。"
          : "导入完成：" + state.trips.length + " 段旅行，" + state.photos.length + " 张照片，" + state.expenses.length + " 笔账单");
        show("home");
      } catch (e) { alert("导入失败：" + (e && e.message ? e.message : e)); }
    };
    fr.readAsText(file);
  }

  /* ---------- 启动 ---------- */
  $("#btnNew").addEventListener("click", function () { openForm(null); });
  var mobileShareBtn = $("#mobileShareBtn");
  if (mobileShareBtn) mobileShareBtn.addEventListener("click", function () {
    if (window.TJShare) window.TJShare.openExportDialog("share");
  });
  var fabExpense = $("#fabExpense");
  if (fabExpense) fabExpense.addEventListener("click", function () {
    openExpenseForm(null, defaultTripUuid());
  });
  document.querySelectorAll(".tabs a").forEach(function (a) {
    a.addEventListener("click", function (e) { e.preventDefault(); show(a.dataset.v); });
  });

  window.TJ = {
    state: state,
    isDesktop: IS_DESKTOP,
    put: put,
    del: del,
    kvGet: kvGet,
    kvSet: kvSet,
    fileURL: fileURL,
    rememberFile: rememberFile,
    revokeFile: revokeFile,
    saveRecord: saveRecord,
    sortTrips: sortTrips,
    resetFileUrls: resetFileUrls,
    normalizeBackup: normalizeBackup,
    decodeBackupFiles: decodeBackupFiles,
    uniqueTombstones: uniqueTombstones,
    fillPhotoSortOrder: fillPhotoSortOrder,
    data: {
      removeTrip: dataRemoveTrip,
      removePhoto: dataRemovePhoto,
      removeExpense: dataRemoveExpense,
      addPhotos: dataAddPhotos,
      movePhoto: dataMovePhoto,
      saveExpense: dataSaveExpense,
      saveTripLocation: dataSaveTripLocation,
      setTripShared: dataSetTripShared,
      applySnapshot: dataApplySnapshot
    },
    helpers: {
      el: el,
      esc: esc,
      hex32: hex32,
      now: now,
      recTime: recTime,
      money: money,
      fmtDate: fmtDate,
      days: days,
      photoCount: photoCount,
      orderedPhotos: orderedPhotos,
      expensesOf: expensesOf,
      sortExpenses: sortExpenses,
      sumExpenses: sumExpenses,
      parseMinor: parseMinor,
      byUuid: byUuid,
      fillPhotoSortOrder: fillPhotoSortOrder,
      CATS: CATS,
      SUBCATS: SUBCATS,
      PAYMENTS: PAYMENTS,
      CUR_SYMBOLS: CUR_SYMBOLS
    }
  };

  openDB().then(async function (d) {
    db = d;
    await loadAll();
    if (!IS_DESKTOP) {
      renderHome();
      show("home");
    }
    window.__TJ_READY = true;
    window.dispatchEvent(new CustomEvent("tj-ready"));
  }).catch(function (e) {
    window.__TJ_READY = true;
    var msg = "<p style='padding:26px;font-size:14px;line-height:1.9'>" +
      "<b>无法使用本地存储，启动失败。</b><br>" + esc(e.message) +
      "<br><br>常见原因：<br>" +
      "1. 用「文件预览」打开（iOS 文件 App / 某些文件管理器）——请改用 Chrome / Edge / Safari 直接打开；<br>" +
      "2. 浏览器无痕模式或禁用了网站数据；<br>" +
      "3. iOS 对本地文件的存储限制较严，建议改用在线版或支持浏览器的文件 App。</p>";
    var host = document.querySelector(IS_DESKTOP ? "#desktopView" : "#v-home");
    if (host) host.innerHTML = msg;
  });

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  }
})();
