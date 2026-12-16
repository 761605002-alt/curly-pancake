/* Travel Journal v5 · 电脑端界面（沿用旧电脑端排版与桌面交互） */
(function () {
  "use strict";
  if (!window.TJ || !TJ.isDesktop) return;
  var H = TJ.helpers;
  var el = H.el;
  var root, nav, worldMap = null, tripMap = null;
  var route = "home", currentTripUuid = null, formTripUuid = null, searchQuery = "";
  var navStarted = false, lbList = [], lbIdx = 0, lbOpened = false, heroTimer = null;
  var DESKTOP_MODE = true;
  var SVG_PHOTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="7" width="18" height="13" rx="2.5"/><circle cx="12" cy="13.2" r="3.4"/><path d="M8.2 7l1.3-2.4h5L15.8 7"/></svg>';
  var TILE_SOURCES = [
    { url: "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}", maxZoom: 18, subdomains: "1234", attribution: "&copy; 高德地图" },
    { url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", maxZoom: 19, attribution: "&copy; OpenStreetMap" }
  ];

  function $(s) { return document.querySelector(s); }
  function esc(s) { return H.esc(s); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function nowStamp(ms) { return ms ? new Date(ms).toLocaleString("zh-CN", { hour12: false }) : "—"; }
  function findTrip(uuid) { return TJ.state.trips.find(function (t) { return t.uuid === uuid; }); }
  function coverUrl(trip, fallback) {
    if (trip && trip.cover) {
      var u = TJ.fileURL(trip.cover);
      if (u) return u;
    }
    return fallback;
  }
  function coverImage(src, alt, fallback) {
    var img = document.createElement("img");
    img.loading = "lazy"; img.alt = alt || "";
    img.src = src || fallback;
    img.onerror = function () { if (this.src.indexOf(fallback) < 0) this.src = fallback; };
    return img;
  }
  function emptyState(title, text, buttonText, onClick) {
    var box = el("div", "empty");
    box.appendChild(el("div", "empty-icon", "✳"));
    box.appendChild(el("h3", "", title));
    box.appendChild(el("p", "", text));
    if (buttonText) {
      var b = el("button", "btn btn-gold", buttonText);
      b.type = "button"; if (onClick) b.addEventListener("click", onClick);
      box.appendChild(b);
    }
    return box;
  }
  function setBodyPage(kind) {
    document.body.classList.remove("home-cover", "has-cover");
    if (kind === "home") document.body.classList.add("home-cover");
    else document.body.classList.add("has-cover");
    document.body.classList.remove("has-fab", "lb-open");
  }
  function setActiveNav(view) {
    var active = view === "detail" || view === "form" ? "trips" : view;
    if (!nav) return;
    nav.querySelectorAll(".nav-links a").forEach(function (a) {
      a.classList.toggle("active", a.dataset.view === active);
    });
  }
  function destroyMaps() {
    if (worldMap) { try { worldMap.remove(); } catch (e) {} worldMap = null; }
    if (tripMap) { try { tripMap.remove(); } catch (e) {} tripMap = null; }
  }
  function navigate(view, opts) {
    opts = opts || {};
    closeDesktopLightbox();
    destroyMaps();
    route = view;
    if (view === "detail") currentTripUuid = opts.tripUuid || currentTripUuid;
    if (view === "form") formTripUuid = opts.tripUuid || null;
    if (view === "trips" && opts.q != null) searchQuery = opts.q;
    try {
      sessionStorage.setItem("tjDesktopRoute", JSON.stringify({ view: view, tripUuid: currentTripUuid, formTripUuid: formTripUuid, q: searchQuery }));
    } catch (e) {}
    renderRoute();
    if (opts.scrollToLedger) {
      setTimeout(function () { var lg = $("#ledger"); if (lg) lg.scrollIntoView({ behavior: "smooth", block: "start" }); }, 40);
    } else if (opts.preserveScroll) {
      window.scrollTo(0, typeof opts.scrollY === "number" ? opts.scrollY : window.scrollY);
    } else {
      window.scrollTo(0, 0);
    }
  }
  function refreshDetailPreserveScroll(tripUuid) {
    var y = window.scrollY;
    navigate("detail", { tripUuid: tripUuid, preserveScroll: true, scrollY: y });
  }

  /* ---------- 页封面 / 旅行卡 ---------- */
  function pageCover(o) {
    var sec = el("section", "page-cover" + (o.compact ? " compact" : ""));
    sec.appendChild(coverImage(o.image, o.alt || "", "./static/img/cover/fallback.jpg"));
    sec.appendChild(el("div", "page-cover-overlay"));
    var inner = el("div", "page-cover-inner");
    if (o.eyebrow) inner.appendChild(el("p", "eyebrow", o.eyebrow));
    var h = document.createElement("h1");
    if (o.titleHtml) h.innerHTML = o.titleHtml; else h.textContent = o.title || "";
    inner.appendChild(h);
    if (o.lead) inner.appendChild(el("p", "lead", o.lead));
    sec.appendChild(inner);
    return sec;
  }
  function tripCard(t) {
    var a = el("a", "trip-card");
    a.href = "#";
    var c = el("div", "trip-cover");
    c.appendChild(coverImage(coverUrl(t, "./static/img/cover/fallback.jpg"), t.title, "./static/img/cover/fallback.jpg"));
    c.appendChild(el("div", "trip-shade"));
    var ph = el("span", "trip-photos");
    ph.innerHTML = SVG_PHOTO + H.photoCount(t.uuid);
    c.appendChild(ph);
    var badge = el("span", "shared-badge" + (t.shared === false ? " private" : ""), t.shared === false ? "仅自己" : "共享");
    c.appendChild(badge);
    var label = el("div", "trip-label");
    label.appendChild(el("p", "trip-kicker", [t.country, t.city, t.start_date ? t.start_date.slice(0, 4) : ""].filter(Boolean).join(" · ") || "TRAVEL JOURNAL"));
    label.appendChild(el("h3", "", t.title));
    var meta = H.fmtDate(t.start_date) + (t.end_date && t.end_date !== t.start_date ? " — " + t.end_date.slice(5, 7) + "." + t.end_date.slice(8, 10) : "");
    var d = H.days(t);
    if (d) meta += " · " + d + " 天";
    label.appendChild(el("p", "trip-meta", meta));
    c.appendChild(label);
    a.appendChild(c);
    var foot = el("div", "trip-foot");
    foot.appendChild(el("p", "trip-summary", t.summary || "一段等待被写下的旅程。"));
    foot.appendChild(el("span", "trip-arrow", "→"));
    a.appendChild(foot);
    a.addEventListener("click", function (e) { e.preventDefault(); navigate("detail", { tripUuid: t.uuid }); });
    return a;
  }
  function gridOfTrips(list) {
    var grid = el("div", "trip-grid");
    list.forEach(function (t) { grid.appendChild(tripCard(t)); });
    return grid;
  }

  /* ---------- 首页 ---------- */
  function renderHome() {
    var cities = new Set(TJ.state.trips.map(function (t) { return t.city; }).filter(Boolean));
    root.innerHTML = "";
    root.insertAdjacentHTML("beforeend",
      '<section class="hero">' +
        '<div class="hero-layers">' +
          '<img class="hero-slide active" src="./static/img/cover/hero-1.jpg" alt="雪山云海">' +
          '<img class="hero-slide" src="./static/img/cover/hero-2.jpg" alt="山湖">' +
          '<img class="hero-slide" src="./static/img/cover/hero-3.jpg" alt="森林山谷">' +
        '</div><div class="hero-overlay"></div>' +
        '<div class="cover-inner"><p class="cover-eyebrow">A LITTLE JOURNEY, A LOT OF MEMORIES</p>' +
        '<h1 class="cover-title">世界很大，<br class="br-m"><em>继续出发</em>。</h1>' +
        '<p class="cover-sub">把走过的每一段路，变成值得珍藏的记忆。</p>' +
        '<div class="cover-actions"><button class="btn btn-gold" type="button" id="heroNew">开启一段新旅程 <b>→</b></button>' +
        '<a class="btn btn-ghost-light" href="#" data-view="trips">翻一翻旅行收藏</a></div></div>' +
        '<div class="cover-scroll"><span>SCROLL TO EXPLORE</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></div>' +
      '</section>' +
      '<section class="stats">' +
        '<div class="stat blue"><div class="stat-icon"><svg viewBox="0 0 24 24"><rect x="3.5" y="7.5" width="17" height="12.5" rx="2.5"/><path d="M8.5 7.5V5.6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.9"/><path d="M3.5 12h17"/></svg></div><strong>' + TJ.state.trips.length + '</strong><span>TRIPS</span><small>已记录旅程</small></div>' +
        '<div class="stat cream"><div class="stat-icon"><svg viewBox="0 0 24 24"><path d="M5.5 21V5.2L12 2.6l6.5 2.6V21"/><path d="M9 9h.01M15 9h.01M9 13h.01M15 13h.01M9 17h.01M15 17h.01M9.5 21v-3.5M14.5 21v-3.5"/></svg></div><strong>' + cities.size + '</strong><span>CITIES</span><small>探索过的城市</small></div>' +
        '<div class="stat sage"><div class="stat-icon"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2.5"/><circle cx="12" cy="13.2" r="3.4"/><path d="M8.2 7l1.3-2.4h5L15.8 7"/></svg></div><strong>' + TJ.state.photos.length + '</strong><span>PHOTOS</span><small>收藏的照片</small></div>' +
      '</section>' +
      '<div class="syncstrip"><span class="syncstrip-ico">👥</span><span class="syncstrip-tx"><b>双人共享</b>用共享包把旅行和照片发给对象；数据只存在各自的浏览器里。</span>' +
      '<span class="syncstrip-actions"><a class="btn btn-small btn-ghost" href="#" data-view="sync">导入 / 共享</a><button class="btn btn-small btn-gold" type="button" id="homeShareBtn">生成共享包</button></span></div>' +
      '<section class="section-head"><div><p class="eyebrow">YOUR JOURNEY, YOUR STORY</p><h2>最近的旅行 <small>Recent trips</small></h2></div><a class="inline-link" href="#" data-view="trips">查看全部 →</a></section>');
    var hb = $("#heroNew"); if (hb) hb.addEventListener("click", function () { navigate("form", { tripUuid: null }); });
    var sb = $("#homeShareBtn"); if (sb) sb.addEventListener("click", function () { TJShare.openExportDialog("share"); });
    if (!TJ.state.trips.length) {
      root.appendChild(emptyState("你的第一段旅程，等待被记录", "添加旅行名称、目的地和照片，开始建立自己的旅行档案。", "＋ 创建第一段旅行", function () { navigate("form", { tripUuid: null }); }));
    } else {
      root.appendChild(gridOfTrips(TJ.state.trips.slice(0, 6)));
    }
    setBodyPage("home");
    setActiveNav("home");
  }

  /* ---------- 世界足迹 ---------- */
  function tripMapIcon(selected) {
    return L.divIcon({ className: "", html: '<span style="display:block;width:24px;height:24px;position:relative"><span style="position:absolute;inset:0;margin:auto;width:13px;height:13px;border-radius:50%;background:' + (selected ? "#4F7488" : "#7396A6") + ';border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.35)"></span></span>', iconSize: [24, 24], iconAnchor: [12, 12] });
  }
  function addMapTiles(map) {
    var idx = 0, errors = 0, layer = null;
    function build() {
      var src = TILE_SOURCES[idx];
      layer = L.tileLayer(src.url, src).addTo(map);
      layer.on("tileerror", function () {
        errors++;
        if (errors >= 8 && idx < TILE_SOURCES.length - 1) { errors = 0; idx++; map.removeLayer(layer); build(); }
      });
    }
    build();
  }
  function renderMapPage() {
    root.innerHTML = "";
    root.appendChild(pageCover({
      image: "./static/img/cover/map.jpg", alt: "从太空看地球",
      eyebrow: "YOUR FOOTPRINTS AROUND THE WORLD",
      titleHtml: '世界足迹 <em>Map.</em>',
      lead: "选择一段旅行，再在地图上点击目的地位置保存坐标。"
    }));
    var body = el("div", "page-body");
    body.insertAdjacentHTML("beforeend",
      '<div class="map-error" id="mapLoadError" hidden>地图资源加载失败。地图功能需要网络连接，请检查网络后刷新页面；其他本地功能不受影响。</div>' +
      '<div class="map-toolbar"><button class="btn btn-ghost btn-small" id="routeToggle" type="button">隐藏旅行路线</button>' +
      '<span class="map-legend"><i class="legend-dot"></i>已点亮城市 <i class="legend-line"></i>旅行路线</span>' +
      '<span class="map-tip-inline" id="tileNotice" hidden>部分地图瓦片加载失败，请检查网络。</span></div>' +
      '<div class="map-layout"><aside class="map-list"><h3>旅行地点</h3><p class="muted">选择档案后，在地图上点击位置保存坐标。</p><div id="mapTripList"></div><div class="selected-place" id="selectedPlace">尚未选择旅行档案</div></aside><div id="worldMap" class="map-canvas"></div></div>' +
      '<p class="map-tip">提示：地图由高德地图 / OpenStreetMap 提供，需要网络连接。点击地图后会将坐标保存在当前浏览器里。</p>');
    root.appendChild(body);
    var listBox = $("#mapTripList");
    var withCoords = TJ.state.trips.filter(function (t) { return t.latitude != null && t.longitude != null; });
    if (!TJ.state.trips.length) {
      listBox.appendChild(el("p", "muted", "先创建旅行档案，再来地图添加足迹。"));
    } else {
      TJ.state.trips.forEach(function (t) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "place-option"; b.dataset.tripUuid = t.uuid;
        if (t.latitude != null && t.longitude != null) b.dataset.coords = "1";
        b.innerHTML = '<span class="place-dot"></span><span><b>' + esc(t.title) + '</b><small>' + esc(t.city || "城市待标注") + ' · ' + esc(t.start_date || "日期未定") + '</small></span><span class="place-check">＋</span>';
        listBox.appendChild(b);
      });
    }
    var selected = null, markers = {}, polyline = null, routeOn = true;
    var mapEl = $("#worldMap");
    if (!window.L) {
      $("#mapLoadError").hidden = false;
      mapEl.appendChild(el("p", "muted", "地图组件不可用，已保存的坐标仍保存在本地。"));
      return;
    }
    worldMap = L.map(mapEl).setView([30, 105], 3);
    addMapTiles(worldMap);
    withCoords.forEach(function (t) {
      markers[t.uuid] = L.marker([t.latitude, t.longitude], { icon: tripMapIcon(false) }).addTo(worldMap).bindPopup(esc(t.title) + (t.city ? " · " + esc(t.city) : ""));
    });
    function drawRoute() {
      if (polyline) { worldMap.removeLayer(polyline); polyline = null; }
      if (!routeOn) return;
      var pts = TJ.state.trips.filter(function (t) { return t.latitude != null && t.longitude != null; }).map(function (t) { return [t.latitude, t.longitude]; });
      if (pts.length > 1) polyline = L.polyline(pts, { color: "#7396A6", weight: 2, opacity: 0.55, dashArray: "5 7" }).addTo(worldMap);
    }
    drawRoute();
    var routeToggle = $("#routeToggle");
    if (routeToggle) routeToggle.addEventListener("click", function () {
      routeOn = !routeOn; routeToggle.textContent = routeOn ? "隐藏旅行路线" : "显示旅行路线"; drawRoute();
    });
    listBox.querySelectorAll(".place-option").forEach(function (b) {
      b.addEventListener("click", function () {
        listBox.querySelectorAll(".place-option").forEach(function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        selected = findTrip(b.dataset.tripUuid);
        $("#selectedPlace").textContent = selected ? ("已选择：" + selected.title) : "尚未选择旅行档案";
        if (selected && selected.latitude != null && selected.longitude != null) {
          worldMap.flyTo([selected.latitude, selected.longitude], Math.max(worldMap.getZoom(), 5), { duration: 0.6 });
        }
      });
    });
    worldMap.on("click", async function (e) {
      if (!selected) { alert("请先选择一段旅行。"); return; }
      selected.latitude = e.latlng.lat; selected.longitude = e.latlng.lng;
      try {
        await TJ.data.saveTripLocation(selected, selected.latitude, selected.longitude);
        if (markers[selected.uuid]) {
          markers[selected.uuid].setLatLng([selected.latitude, selected.longitude]);
          markers[selected.uuid].setPopupContent(esc(selected.title) + (selected.city ? " · " + esc(selected.city) : ""));
        } else {
          markers[selected.uuid] = L.marker([selected.latitude, selected.longitude], { icon: tripMapIcon(false) }).addTo(worldMap).bindPopup(esc(selected.title));
        }
        drawRoute();
      } catch (e2) { alert("保存坐标失败：" + (e2 && e2.message ? e2.message : e2)); }
    });
    setBodyPage("map");
    setActiveNav("map");
  }

  /* ---------- 旅行收藏 ---------- */
  function renderTrips(opts) {
    opts = opts || {};
    root.innerHTML = "";
    var first = TJ.state.trips[0];
    root.appendChild(pageCover({
      image: first ? coverUrl(first, "./static/img/cover/trips.jpg") : "./static/img/cover/trips.jpg",
      alt: "海岸", eyebrow: "THE COLLECTION", titleHtml: '旅行收藏 <em>Trips.</em>',
      lead: "每一段旅程，都值得拥有自己的位置。"
    }));
    var body = el("div", "page-body");
    var form = el("form", "search");
    form.innerHTML = '<input name="q" value="' + esc(searchQuery) + '" placeholder="搜索旅行名称、城市或国家……"><button class="btn btn-small">搜索</button>';
    body.appendChild(form);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      searchQuery = form.querySelector("input").value.trim();
      renderTrips({ focus: true });
    });
    var q = searchQuery.toLowerCase();
    var list = TJ.state.trips.filter(function (t) {
      if (!q) return true;
      return (t.title + " " + (t.city || "") + " " + (t.country || "")).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) {
      body.appendChild(emptyState(q ? "没有找到相关旅行" : "还没有旅行记录", q ? "试试其他关键词，或创建一段新旅行。" : "创建第一段旅行，开始收藏世界。", "＋ 新建旅行", function () { navigate("form", { tripUuid: null }); }));
    } else {
      body.appendChild(gridOfTrips(list));
    }
    root.appendChild(body);
    setBodyPage("trips");
    setActiveNav("trips");
    if (opts.focus) {
      setTimeout(function () { var inp = form.querySelector("input"); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }, 0);
    }
  }

  /* ---------- 账本 ---------- */
  function renderBills() {
    root.innerHTML = "";
    root.appendChild(pageCover({
      image: "./static/img/cover/form.jpg", alt: "山野", eyebrow: "TRAVEL LEDGER",
      titleHtml: '旅行账本 <em>Ledger.</em>', lead: "所有旅程的花费与预算，都收在这里。"
    }));
    var body = el("div", "page-body");
    var totals = {};
    TJ.state.trips.forEach(function (t) {
      var spent = H.sumExpenses(t.uuid);
      var count = H.expensesOf(t.uuid).length;
      var cur = t.currency || "CNY";
      if (!totals[cur]) totals[cur] = { amount: 0, trips: 0, expenses: 0 };
      totals[cur].amount += spent; totals[cur].trips += 1; totals[cur].expenses += count;
    });
    var currencies = Object.keys(totals);
    if (currencies.length) {
      var overview = el("div", "ledger-overview");
      currencies.forEach(function (cur) {
        var card = el("div", "ledger-overview-card");
        card.appendChild(el("p", "eyebrow", cur));
        card.appendChild(el("strong", "", H.money(totals[cur].amount, cur)));
        card.appendChild(el("span", "muted", totals[cur].trips + " 段旅行 · " + totals[cur].expenses + " 笔花费"));
        overview.appendChild(card);
      });
      body.appendChild(overview);
    }
    var head = el("section", "section-head");
    var headWrap = el("div");
    headWrap.appendChild(el("p", "eyebrow", "ALL TRIPS"));
    var h2 = document.createElement("h2"); h2.innerHTML = "行程花费 <small>" + TJ.state.trips.length + " 段旅行 · " + TJ.state.expenses.length + " 笔</small>";
    headWrap.appendChild(h2);
    head.appendChild(headWrap);
    var link = el("a", "inline-link", "旅行收藏 →"); link.href = "#"; link.addEventListener("click", function (e) { e.preventDefault(); navigate("trips"); });
    head.appendChild(link);
    body.appendChild(head);
    if (!TJ.state.trips.length) {
      body.appendChild(emptyState("还没有旅行记录", "先创建一段旅行，再开始记账。", "＋ 新建旅行", function () { navigate("form", { tripUuid: null }); }));
    } else {
      var list = el("div", "ledger-trips");
      TJ.state.trips.forEach(function (t) {
        var spent = H.sumExpenses(t.uuid);
        var cur = t.currency || "CNY";
        var budget = t.budget_minor != null ? Number(t.budget_minor) : null;
        var over = budget != null && spent > budget;
        var a = el("a", "ledger-trip"); a.href = "#";
        var main = el("div", "ledger-trip-main");
        main.appendChild(el("p", "eyebrow", t.start_date || "日期未定"));
        main.appendChild(el("h3", "", t.title));
        main.appendChild(el("p", "muted", (t.city || "") + (t.country ? " · " + t.country : "") + " · " + H.photoCount(t.uuid) + " 张照片 · " + H.expensesOf(t.uuid).length + " 笔花费"));
        a.appendChild(main);
        var side = el("div", "ledger-trip-side");
        side.appendChild(el("strong", "", H.money(spent, cur)));
        if (budget != null && budget > 0) {
          var bar = el("div", "budget-bar thin");
          var fill = document.createElement("i");
          fill.style.width = Math.min(100, Math.round(spent * 100 / budget)) + "%";
          if (over) fill.className = "over";
          bar.appendChild(fill); side.appendChild(bar);
          side.appendChild(el("small", over ? "over" : "", over ? "超支 " + H.money(spent - budget, cur) : "预算 " + H.money(budget, cur) + " · 剩余 " + H.money(budget - spent, cur)));
        } else side.appendChild(el("small", "", "未设置预算"));
        a.appendChild(side);
        a.appendChild(el("span", "trip-arrow", "→"));
        a.addEventListener("click", function (e) { e.preventDefault(); navigate("detail", { tripUuid: t.uuid, scrollToLedger: true }); });
        list.appendChild(a);
      });
      body.appendChild(list);
    }
    root.appendChild(body);
    setBodyPage("bills");
    setActiveNav("bills");
  }

  /* ---------- 旅行详情 ---------- */
  function buildExpenseForm(expense, trip, edit) {
    var cur = trip.currency || "CNY";
    var form = document.createElement("form");
    form.className = edit ? "expense-edit-form" : "expense-form";
    var category = (expense && expense.category && H.CATS[expense.category]) ? expense.category : "food";
    var categoryOptions = Object.keys(H.CATS).map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === category ? " selected" : "") + '>' + esc(H.CATS[k]) + "</option>";
    }).join("");
    function paymentOptions(selected) {
      return '<option value="">暂不填写</option>' + Object.keys(H.PAYMENTS).map(function (k) {
        return '<option value="' + esc(k) + '"' + (k === selected ? " selected" : "") + '>' + esc(H.PAYMENTS[k]) + "</option>";
      }).join("");
    }
    function subcatOptions(cat, selected) {
      return '<option value="">不细分</option>' + (H.SUBCATS[cat] || []).map(function (x) {
        return '<option value="' + esc(x) + '"' + (x === selected ? " selected" : "") + '>' + esc(x) + "</option>";
      }).join("");
    }
    var amount = expense ? (Number(expense.amount_minor) / 100).toFixed(2) : "";
    var date = (expense && expense.spent_on) || todayStr();
    var title = expense ? (expense.title || "") : "";
    var note = expense ? (expense.note || "") : "";
    var sub = expense ? (expense.subcategory || "") : "";
    var pay = expense ? (expense.payment_method || "") : "";
    var rate = expense && expense.cny_rate != null ? expense.cny_rate : "";
    form.innerHTML =
      '<div class="form-row">' +
        '<label>金额（' + esc(cur) + '）<input name="amount" type="number" step="0.01" min="0.01" required inputmode="decimal" placeholder="例如 58" value="' + esc(amount) + '"></label>' +
        '<label>分类<select name="category">' + categoryOptions + '</select></label>' +
      '</div>' +
      '<div class="form-row">' +
        '<label>日期<input name="spent_on" type="date" value="' + esc(date) + '" required></label>' +
        '<label>名称（可选）<input name="title" maxlength="100" placeholder="例如：午餐" value="' + esc(title) + '"></label>' +
      '</div>' +
      '<div class="form-row">' +
        '<label>细分类别<select name="subcategory">' + subcatOptions(category, sub) + '</select></label>' +
        '<label>支付方式<select name="payment_method">' + paymentOptions(pay) + '</select></label>' +
      '</div>' +
      (cur !== "CNY" ? '<label>人民币参考汇率（1 ' + esc(cur) + ' = 多少 CNY）<input name="cny_rate" type="number" step="0.000001" min="0.000001" placeholder="可选，例如日元 0.048" value="' + esc(rate) + '"></label>' +
        '<p class="muted ledger-rate-hint">汇率按本笔记录保存，仅作人民币参考；留空则不换算，不影响原币账目。</p>' : '') +
      '<label>备注（可选）<input name="note" maxlength="500" placeholder="和谁、为什么……" value="' + esc(note) + '"></label>' +
      '<div class="form-actions"><button class="btn btn-small">' + (edit ? "保存修改" : "保存这笔花费") + '</button></div>';
    var catSel = form.querySelector('select[name="category"]');
    var subSel = form.querySelector('select[name="subcategory"]');
    catSel.addEventListener("change", function () { subSel.innerHTML = subcatOptions(catSel.value, ""); });
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var amountMinor = H.parseMinor(fd.get("amount"));
      if (amountMinor === null || amountMinor <= 0) { alert("请输入正确的金额（数字，最多两位小数，且大于 0）。"); return; }
      var day = String(fd.get("spent_on") || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) { alert("日期格式不正确。"); return; }
      var rateRaw = String(fd.get("cny_rate") || "").trim();
      var rateVal = cur !== "CNY" && rateRaw ? Number(rateRaw) : null;
      if (cur !== "CNY" && rateVal !== null && (!isFinite(rateVal) || rateVal <= 0 || rateVal > 1000000)) { alert("请输入大于 0 的有效人民币参考汇率。"); return; }
      var rec = {
        uuid: expense ? expense.uuid : H.hex32(),
        trip_uuid: trip.uuid,
        title: String(fd.get("title") || "").trim() || H.CATS[fd.get("category")] || "其他",
        category: fd.get("category") || "other",
        amount_minor: amountMinor,
        spent_on: day,
        note: String(fd.get("note") || "").trim(),
        subcategory: fd.get("subcategory") || "",
        payment_method: fd.get("payment_method") || "",
        cny_rate: rateVal,
        cny_minor: rateVal !== null ? Math.round(amountMinor * rateVal) : null,
        t: H.now()
      };
      try {
        await TJ.data.saveExpense(rec);
        var y = window.scrollY;
        navigate("detail", { tripUuid: trip.uuid, preserveScroll: true, scrollY: y });
      } catch (err) { alert("保存失败：" + (err && err.message ? err.message : err)); }
    });
    return form;
  }

  function buildLedgerSection(trip) {
    var cur = trip.currency || "CNY";
    var exps = H.sortExpenses(H.expensesOf(trip.uuid));
    var total = exps.reduce(function (s, e) { return s + (Number(e.amount_minor) || 0); }, 0);
    var budget = trip.budget_minor != null ? Number(trip.budget_minor) : null;
    var section = el("section", "content-section ledger-section"); section.id = "ledger";
    var head = el("div", "section-head compact");
    var hw = el("div");
    hw.appendChild(el("p", "eyebrow", "TRAVEL LEDGER"));
    var h2 = document.createElement("h2"); h2.innerHTML = "旅行账单 <small>" + exps.length + " 笔</small>";
    hw.appendChild(h2); head.appendChild(hw); section.appendChild(head);
    var summary = el("div", "ledger-summary");
    var lt = el("div", "ledger-total");
    lt.appendChild(el("p", "ledger-label", "已花 · " + cur));
    lt.appendChild(el("strong", "", H.money(total, cur)));
    if (budget != null && budget > 0) {
      var over = total > budget;
      var meta = el("div", "budget-meta");
      meta.appendChild(el("span", "", "预算 " + H.money(budget, cur)));
      meta.appendChild(el("span", over ? "over" : "", over ? "超支 " + H.money(total - budget, cur) : "剩余 " + H.money(budget - total, cur)));
      lt.appendChild(meta);
      var bar = el("div", "budget-bar"); var fill = document.createElement("i");
      fill.style.width = Math.min(100, Math.round(total * 100 / budget)) + "%";
      if (over) fill.className = "over";
      bar.appendChild(fill); lt.appendChild(bar);
    } else {
      var nb = el("p", "muted"); nb.appendChild(document.createTextNode("未设置预算 · "));
      var sl = el("a", "inline-link", "去设置 →"); sl.href = "#";
      sl.addEventListener("click", function (e) { e.preventDefault(); navigate("form", { tripUuid: trip.uuid }); });
      nb.appendChild(sl); lt.appendChild(nb);
    }
    summary.appendChild(lt);
    var catBox = el("div", "ledger-cats");
    var cats = {};
    exps.forEach(function (e) { var k = H.CATS[e.category] ? e.category : "other"; cats[k] = (cats[k] || 0) + (Number(e.amount_minor) || 0); });
    var catKeys = Object.keys(cats).filter(function (k) { return cats[k] > 0; }).sort(function (a, b) { return cats[b] - cats[a]; });
    if (!catKeys.length) catBox.appendChild(el("p", "muted", "还没有花费记录。"));
    catKeys.forEach(function (k) {
      var row = el("div", "cat-row c-" + k);
      row.appendChild(el("span", "cat-name", H.CATS[k] || "其他"));
      var cbar = el("span", "cat-bar"); var cf = document.createElement("i"); cf.style.width = (total ? Math.round(cats[k] * 100 / total) : 0) + "%"; cbar.appendChild(cf); row.appendChild(cbar);
      row.appendChild(el("span", "cat-amt", H.money(cats[k], cur)));
      catBox.appendChild(row);
    });
    summary.appendChild(catBox); section.appendChild(summary);
    var addDetails = document.createElement("details"); addDetails.className = "expense-add";
    var sm = document.createElement("summary"); sm.className = "btn btn-gold btn-small"; sm.textContent = "＋ 记一笔"; addDetails.appendChild(sm);
    addDetails.appendChild(buildExpenseForm(null, trip, false)); section.appendChild(addDetails);
    if (exps.length) {
      var list = el("div", "expense-list");
      var groups = [];
      exps.forEach(function (e) {
        var day = e.spent_on || "未填日期";
        if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day: day, items: [], total: 0 });
        groups[groups.length - 1].items.push(e); groups[groups.length - 1].total += Number(e.amount_minor) || 0;
      });
      groups.forEach(function (g) {
        var dayBox = el("div", "expense-day");
        var dh = el("div", "expense-day-head"); dh.appendChild(el("span", "", g.day)); dh.appendChild(el("b", "", H.money(g.total, cur))); dayBox.appendChild(dh);
        g.items.forEach(function (e) {
          var item = el("div", "expense-item");
          var details = document.createElement("details"); details.className = "expense-edit";
          var sum = document.createElement("summary");
          var main = el("span", "expense-main");
          main.appendChild(el("span", "expense-cat c-" + (H.CATS[e.category] ? e.category : "other"), H.CATS[e.category] || "其他"));
          main.appendChild(el("span", "expense-title", e.title || H.CATS[e.category] || "其他"));
          if (e.subcategory) main.appendChild(el("span", "expense-note", e.subcategory));
          if (e.payment_method && H.PAYMENTS[e.payment_method]) main.appendChild(el("span", "expense-note", H.PAYMENTS[e.payment_method]));
          if (e.note) main.appendChild(el("span", "expense-note", e.note));
          sum.appendChild(main);
          var amount = el("strong", "expense-amount");
          amount.appendChild(document.createTextNode(H.money(e.amount_minor, cur)));
          if (cur !== "CNY" && e.cny_minor != null) {
            var cny = document.createElement("small"); cny.className = "expense-cny"; cny.textContent = "≈ " + H.money(e.cny_minor, "CNY"); amount.appendChild(document.createElement("br")); amount.appendChild(cny);
          }
          sum.appendChild(amount);
          sum.appendChild(el("span", "expense-edit-hint", "编辑"));
          details.appendChild(sum);
          details.appendChild(buildExpenseForm(e, trip, true));
          item.appendChild(details);
          var delForm = el("form", "expense-del");
          var del = document.createElement("button"); del.type = "button"; del.title = "删除这笔花费"; del.textContent = "×";
          del.addEventListener("click", async function () {
            if (!confirm("删除这笔花费？")) return;
            try { await TJ.data.removeExpense(e); navigate("detail", { tripUuid: trip.uuid, preserveScroll: true, scrollY: window.scrollY }); }
            catch (err) { alert("删除失败：" + (err && err.message ? err.message : err)); }
          });
          delForm.appendChild(del); item.appendChild(delForm);
          dayBox.appendChild(item);
        });
        list.appendChild(dayBox);
      });
      section.appendChild(list);
    } else {
      section.appendChild(el("p", "muted", "还没有账单，点「记一笔」开始记录。"));
    }
    return section;
  }

  function movePhotoDesktop(trip, grid, photoUuid, dir) {
    var photo = TJ.state.photos.find(function (p) { return p.uuid === photoUuid; });
    if (!photo) return;
    var y = window.scrollY;
    TJ.data.movePhoto(photo, dir).then(function (moved) {
      if (!moved) return;
      var cards = {};
      grid.querySelectorAll(".photo-card").forEach(function (card) { cards[card.getAttribute("data-photo-id")] = card; });
      H.orderedPhotos(trip.uuid).forEach(function (p) {
        var card = cards[p.uuid]; if (card) grid.appendChild(card);
      });
      var figs = grid.querySelectorAll(".photo-card");
      figs.forEach(function (card, i) {
        var up = card.querySelector('button[data-move="up"]'); var down = card.querySelector('button[data-move="down"]');
        if (up) up.disabled = i === 0;
        if (down) down.disabled = i === figs.length - 1;
      });
      window.scrollTo(0, y);
    }).catch(function (err) { alert("排序失败：" + (err && err.message ? err.message : err)); });
  }

  function buildPhotoSection(trip) {
    var phs = H.orderedPhotos(trip.uuid);
    var section = el("section", "content-section"); section.id = "photos";
    var head = el("div", "section-head compact");
    var hw = el("div");
    hw.appendChild(el("p", "eyebrow", "PHOTO COLLECTION"));
    var h2 = document.createElement("h2"); h2.innerHTML = "旅行照片 <small>" + phs.length + " photos</small>";
    hw.appendChild(h2); head.appendChild(hw); section.appendChild(head);
    if (phs.length) {
      var grid = el("div", "photo-grid");
      phs.forEach(function (p, i) {
        var figure = el("figure", "photo-card"); figure.setAttribute("data-photo-id", p.uuid);
        var img = document.createElement("img");
        img.loading = "lazy"; img.src = TJ.fileURL(p.filename) || "./static/img/cover/fallback.jpg"; img.alt = p.caption || "旅行照片";
        img.addEventListener("click", function () { openDesktopLightbox(trip.uuid, p.uuid, img); });
        figure.appendChild(img);
        var move = el("form", "photo-move");
        var up = document.createElement("button"); up.type = "button"; up.dataset.move = "up"; up.title = "照片前移"; up.setAttribute("aria-label", "照片前移"); up.textContent = "↑"; up.disabled = i === 0;
        var down = document.createElement("button"); down.type = "button"; down.dataset.move = "down"; down.title = "照片后移"; down.setAttribute("aria-label", "照片后移"); down.textContent = "↓"; down.disabled = i === phs.length - 1;
        up.addEventListener("click", function (e) { e.preventDefault(); movePhotoDesktop(trip, grid, p.uuid, -1); });
        down.addEventListener("click", function (e) { e.preventDefault(); movePhotoDesktop(trip, grid, p.uuid, 1); });
        move.appendChild(up); move.appendChild(down); figure.appendChild(move);
        var del = el("form", "photo-delete");
        var x = document.createElement("button"); x.type = "button"; x.title = "删除照片"; x.textContent = "×";
        x.addEventListener("click", async function (e) {
          e.preventDefault();
          if (!confirm("删除这张照片？")) return;
          var y = window.scrollY;
          try { await TJ.data.removePhoto(p); navigate("detail", { tripUuid: trip.uuid, preserveScroll: true, scrollY: y }); }
          catch (err) { alert("删除失败：" + (err && err.message ? err.message : err)); }
        });
        del.appendChild(x); figure.appendChild(del);
        if (p.caption) figure.appendChild(el("figcaption", "photo-caption", p.caption));
        grid.appendChild(figure);
      });
      section.appendChild(grid);
    } else {
      section.appendChild(el("p", "muted", "还没有照片，上传一些沿途的风景吧。"));
    }
    var upForm = el("form", "photo-upload");
    upForm.innerHTML = '<label>添加旅行照片（可多选）<input type="file" name="photos" accept="image/*" multiple required></label><input name="caption" placeholder="为这批照片添加说明（可选）"><button class="btn btn-small">上传照片</button>';
    upForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      var input = upForm.querySelector('input[name="photos"]');
      if (!input.files || !input.files.length) { alert("请选择照片。"); return; }
      var btn = upForm.querySelector("button"); btn.disabled = true; btn.textContent = "上传中…";
      var y = window.scrollY;
      try {
        await TJ.data.addPhotos(input.files, trip, upForm.querySelector('input[name="caption"]').value.trim());
        navigate("detail", { tripUuid: trip.uuid, preserveScroll: true, scrollY: y });
      } catch (err) {
        btn.disabled = false; btn.textContent = "上传照片";
        alert("上传失败：" + (err && err.message ? err.message : err));
      }
    });
    section.appendChild(upForm);
    return section;
  }

  function renderDetail(tripUuid) {
    var trip = findTrip(tripUuid);
    if (!trip) { navigate("trips"); return; }
    root.innerHTML = "";
    root.appendChild(pageCover({
      image: coverUrl(trip, "./static/img/cover/fallback.jpg"), alt: trip.title,
      eyebrow: [trip.country, trip.city].filter(Boolean).join(" · ") || "TRAVEL JOURNAL",
      title: trip.title,
      lead: (trip.start_date || "日期待补充") + (trip.end_date ? " — " + trip.end_date : "") + (H.days(trip) ? " · " + H.days(trip) + " 天" : "") + " · " + (trip.shared === false ? "仅自己" : "共享")
    }));
    var body = el("div", "page-body");
    var toolbar = el("div", "detail-toolbar");
    var back = el("a", "inline-link", "← 返回旅行收藏"); back.href = "#"; back.addEventListener("click", function (e) { e.preventDefault(); navigate("trips"); });
    toolbar.appendChild(back);
    var tools = document.createElement("div");
    var edit = el("button", "btn btn-ghost btn-small", "编辑档案"); edit.type = "button"; edit.addEventListener("click", function () { navigate("form", { tripUuid: trip.uuid }); });
    var del = el("button", "btn btn-danger btn-small", "删除"); del.type = "button"; del.addEventListener("click", async function () {
      if (!confirm("确定删除这段旅行及其照片吗？此操作无法撤销。")) return;
      try { await TJ.data.removeTrip(trip); navigate("trips"); }
      catch (err) { alert("删除失败：" + (err && err.message ? err.message : err)); }
    });
    tools.appendChild(edit); tools.appendChild(del); toolbar.appendChild(tools); body.appendChild(toolbar);
    var layout = el("div", "diary-layout"); var main = el("div", "diary-main");
    var story = el("section", "content-section");
    story.appendChild(el("p", "eyebrow", "THE STORY"));
    story.appendChild(el("h2", "", "关于这段旅程"));
    story.appendChild(el("p", "story-text", trip.notes || trip.summary || "这段旅程的故事，还等待你亲自写下。"));
    main.appendChild(story);
    main.appendChild(buildLedgerSection(trip));
    main.appendChild(buildPhotoSection(trip));
    layout.appendChild(main);
    var aside = el("aside", "diary-side");
    var details = el("div", "side-card");
    details.appendChild(el("p", "eyebrow", "TRIP DETAILS")); details.appendChild(el("h3", "", "旅行概况"));
    var dl = document.createElement("dl");
    [["目的地", (trip.city || "未填写") + (trip.country ? "，" + trip.country : "")], ["开始日期", trip.start_date || "未填写"], ["结束日期", trip.end_date || "未填写"], ["旅行天数", H.days(trip) ? H.days(trip) + " 天" : "—"], ["共享", trip.shared === false ? "仅自己" : "与对象共享"], ["最近修改", nowStamp(trip.t)]].forEach(function (pair) {
      dl.appendChild(el("dt", "", pair[0])); dl.appendChild(el("dd", "", pair[1]));
    });
    details.appendChild(dl);
    var mapLink = el("a", "inline-link", "在地图中管理位置 →"); mapLink.href = "#"; mapLink.addEventListener("click", function (e) { e.preventDefault(); navigate("map"); }); details.appendChild(mapLink);
    aside.appendChild(details);
    var mapCard = el("div", "side-card");
    mapCard.appendChild(el("p", "eyebrow", "ON THE MAP")); mapCard.appendChild(el("h3", "", "旅程位置"));
    if (trip.latitude != null && trip.longitude != null) {
      var mapBox = el("div", "trip-map"); mapBox.id = "dTripMap"; mapCard.appendChild(mapBox);
      mapCard.appendChild(el("p", "muted map-coord", Number(trip.latitude).toFixed(4) + ", " + Number(trip.longitude).toFixed(4)));
    } else {
      var p = el("p", "muted"); p.appendChild(document.createTextNode("尚未在地图上标记位置。"));
      mapCard.appendChild(p);
    }
    aside.appendChild(mapCard);
    layout.appendChild(aside); body.appendChild(layout); root.appendChild(body);
    setBodyPage("detail"); setActiveNav("detail");
    if (trip.latitude != null && trip.longitude != null) initTripMap(trip);
    else if (tripMap) { try { tripMap.remove(); } catch (e) {} tripMap = null; }
  }
  function initTripMap(trip) {
    var box = $("#dTripMap"); if (!box || !window.L) return;
    tripMap = L.map(box).setView([trip.latitude, trip.longitude], 6);
    addMapTiles(tripMap);
    L.marker([trip.latitude, trip.longitude], { icon: tripMapIcon(false) }).addTo(tripMap).bindPopup(esc(trip.title));
  }

  /* ---------- 编辑 / 新建旅行 ---------- */
  function renderForm() {
    var trip = formTripUuid ? findTrip(formTripUuid) : null;
    if (formTripUuid && !trip) { navigate("trips"); return; }
    root.innerHTML = "";
    root.appendChild(pageCover({
      image: "./static/img/cover/form.jpg", alt: "青绿丘陵", compact: true,
      eyebrow: trip ? "EDIT THE ARCHIVE" : "MAKE A NEW MEMORY",
      titleHtml: (trip ? "编辑旅行" : "记录新旅程") + " <em>✳</em>",
      lead: "先写下基本信息，之后还可以继续添加照片与回忆。"
    }));
    var body = el("div", "page-body tight");
    var form = document.createElement("form"); form.className = "editor";
    var cur = (trip && trip.currency) || "CNY";
    var currencyOptions = Object.keys(H.CUR_SYMBOLS).map(function (code) {
      return '<option value="' + esc(code) + '"' + (code === cur ? " selected" : "") + '>' + esc(code) + " " + esc(H.CUR_SYMBOLS[code]) + "</option>";
    }).join("");
    form.innerHTML =
      '<section class="form-section"><h2><span>01</span> 旅行信息</h2>' +
      '<label>旅行名称 <b>*</b><input name="title" required maxlength="100" placeholder="例如：乌兰察布 · 风与草原" value="' + esc(trip ? trip.title : "") + '"></label>' +
      '<div class="form-row"><label>城市 / 地区<input name="city" placeholder="例如：乌兰察布" value="' + esc(trip ? trip.city : "") + '"></label><label>国家 / 地区<input name="country" placeholder="例如：中国" value="' + esc(trip ? trip.country : "") + '"></label></div>' +
      '<div class="form-row"><label>开始日期<input type="date" name="start_date" value="' + esc(trip ? (trip.start_date || "") : "") + '"></label><label>结束日期<input type="date" name="end_date" value="' + esc(trip ? (trip.end_date || "") : "") + '"></label></div>' +
      '<div class="form-row"><label>结算币种<select name="currency">' + currencyOptions + '</select></label><label>旅行预算（可选）<input type="number" name="budget" step="0.01" min="0" inputmode="decimal" placeholder="例如 5000" value="' + (trip && trip.budget_minor != null ? (Number(trip.budget_minor) / 100).toFixed(2) : "") + '"></label></div>' +
      '<small class="hint">预算用于显示花费进度，留空表示不设预算；金额单位就是这里选的币种。</small>' +
      '<label>一句话简介<textarea name="summary" rows="2" placeholder="用一句话描述这段旅程……">' + esc(trip ? (trip.summary || "") : "") + '</textarea></label>' +
      '<label class="form-check"><input type="checkbox" name="shared"' + (trip ? (trip.shared !== false ? " checked" : "") : " checked") + '> 与对象共享这段旅行</label>' +
      '</section>' +
      '<section class="form-section"><h2><span>02</span> 旅行封面</h2><label class="upload-label">＋ 选择一张封面照片<input type="file" name="cover" accept="image/*"></label><small class="hint">' + (trip && trip.cover ? "已有封面，继续使用；选择新文件可替换。" : "支持 JPG、PNG、WEBP、GIF；单张图片建议小于 10MB。") + '</small></section>' +
      '<section class="form-section"><h2><span>03</span> 旅行笔记</h2><label>写下这段旅程<textarea name="notes" rows="6" placeholder="那些值得记住的瞬间……">' + esc(trip ? (trip.notes || "") : "") + '</textarea></label></section>' +
      '<div class="form-actions"><button type="button" class="inline-link" id="formCancel">取消</button><button class="btn">保存旅行档案 →</button></div>';
    form.querySelector("#formCancel").addEventListener("click", function () { if (trip) navigate("detail", { tripUuid: trip.uuid }); else navigate("trips"); });
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var budgetTxt = String(fd.get("budget") || "").trim();
      var budgetMinor = budgetTxt ? H.parseMinor(budgetTxt) : null;
      if (budgetTxt && (budgetMinor === null || budgetMinor < 0)) { alert("预算格式不正确（请输入数字，最多两位小数）。"); return; }
      if (budgetMinor === 0) budgetMinor = null;
      var rec = {
        uuid: trip ? trip.uuid : H.hex32(),
        title: String(fd.get("title") || "").trim() || "未命名旅程",
        city: String(fd.get("city") || "").trim(),
        country: String(fd.get("country") || "").trim(),
        start_date: fd.get("start_date") || null,
        end_date: fd.get("end_date") || null,
        summary: String(fd.get("summary") || "").trim(),
        notes: String(fd.get("notes") || ""),
        cover: trip ? trip.cover : null,
        latitude: trip ? trip.latitude : null,
        longitude: trip ? trip.longitude : null,
        currency: fd.get("currency") || "CNY",
        budget_minor: budgetMinor,
        shared: !!form.querySelector('input[name="shared"]').checked,
        t: H.now()
      };
      try {
        await TJ.saveRecord(rec, form.querySelector('input[name="cover"]').files[0] || null);
        navigate("detail", { tripUuid: rec.uuid });
      } catch (err) { alert("保存失败：" + (err && err.message ? err.message : err)); }
    });
    body.appendChild(form); root.appendChild(body);
    setBodyPage("form"); setActiveNav("form");
  }

  /* ---------- 灯箱 ---------- */
  function desktopLbEls() {
    return {
      lb: $("#dLightbox"), img: $("#dLbImg"), caption: $("#dLbCaption"), counter: $("#dLbCounter"),
      strip: $("#dLbStrip"), edit: $("#dLbCaptionEdit")
    };
  }
  function ensureLbStrip() {
    var lb = $("#dLightbox");
    var strip = $("#dLbStrip");
    if (!strip && lb) {
      strip = el("div", "lb-strip"); strip.id = "dLbStrip";
      lb.appendChild(strip);
    }
    return strip;
  }
  function renderDesktopLb() {
    var ls = desktopLbEls();
    var p = lbList[lbIdx]; if (!p || !ls.lb) return;
    ls.img.src = TJ.fileURL(p.filename) || "./static/img/cover/fallback.jpg";
    ls.caption.textContent = p.caption || "没有描述";
    ls.counter.textContent = (lbIdx + 1) + " / " + lbList.length;
    if (ls.strip) {
      ls.strip.querySelectorAll("img").forEach(function (t, i) { t.classList.toggle("active", i === lbIdx); });
    }
  }
  function openDesktopLightbox(tripUuid, photoUuid, fromEl) {
    var photos = H.orderedPhotos(tripUuid);
    var idx = photos.findIndex(function (p) { return p.uuid === photoUuid; });
    if (idx < 0) return;
    lbList = photos; lbIdx = idx;
    var ls = desktopLbEls(); if (!ls.lb) return;
    var strip = ensureLbStrip(); strip.innerHTML = "";
    photos.forEach(function (p, i) {
      var t = document.createElement("img");
      t.src = TJ.fileURL(p.filename) || "./static/img/cover/fallback.jpg";
      t.alt = "";
      t.title = p.caption || "";
      t.addEventListener("click", function () { lbIdx = (i + lbList.length) % lbList.length; renderDesktopLb(); });
      strip.appendChild(t);
    });
    renderDesktopLb();
    ls.lb.hidden = false;
    document.body.classList.add("no-scroll");
    document.documentElement.classList.add("no-scroll");
    lbOpened = true;
  }
  function closeDesktopLightbox() {
    var lb = $("#dLightbox"); if (!lb) return;
    lb.hidden = true;
    document.body.classList.remove("no-scroll"); document.documentElement.classList.remove("no-scroll");
    lbOpened = false;
  }
  function initLightboxHandlers() {
    var lb = $("#dLightbox");
    if (!lb) return;
    $("#dLbClose").addEventListener("click", closeDesktopLightbox);
    $("#dLbPrev").addEventListener("click", function () { if (!lbList.length) return; lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; renderDesktopLb(); });
    $("#dLbNext").addEventListener("click", function () { if (!lbList.length) return; lbIdx = (lbIdx + 1) % lbList.length; renderDesktopLb(); });
    $("#dLbCaptionEdit").addEventListener("click", async function () {
      var p = lbList[lbIdx]; if (!p) return;
      var caption = prompt("编辑照片描述", p.caption || "");
      if (caption === null) return;
      p.caption = caption.trim(); p.t = H.now();
      try {
        await TJ.put("photos", p);
        renderDesktopLb();
        var card = root.querySelector('.photo-card[data-photo-id="' + p.uuid + '"]');
        if (card) {
          var cap = card.querySelector(".photo-caption");
          if (p.caption) {
            if (!cap) { cap = el("figcaption", "photo-caption"); card.appendChild(cap); }
            cap.textContent = p.caption;
          } else if (cap) {
            cap.remove();
          }
        }
      } catch (e) { alert("保存描述失败：" + (e && e.message ? e.message : e)); }
    });
    lb.addEventListener("click", function (e) { if (e.target === lb) closeDesktopLightbox(); });
    document.addEventListener("keydown", function (e) {
      if (!lbOpened) return;
      if (e.key === "Escape") closeDesktopLightbox();
      else if (e.key === "ArrowLeft" && lbList.length) { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; renderDesktopLb(); }
      else if (e.key === "ArrowRight" && lbList.length) { lbIdx = (lbIdx + 1) % lbList.length; renderDesktopLb(); }
    });
  }

  function renderSync() {
    if (window.TJShare) {
      TJShare.renderDesktopPage(root);
      setBodyPage("sync"); setActiveNav("sync");
    } else {
      root.appendChild(emptyState("共享组件未加载", "请刷新页面后重试。", "刷新", function () { location.reload(); }));
    }
  }

  function renderRoute() {
    try { if (route === "home") renderHome(); else if (route === "trips") renderTrips(); else if (route === "bills") renderBills(); else if (route === "map") renderMapPage(); else if (route === "sync") renderSync(); else if (route === "detail") renderDetail(currentTripUuid); else if (route === "form") renderForm(); else renderHome(); }
    catch (e) {
      root.innerHTML = '<div class="empty"><div class="empty-icon">✳</div><h3>页面渲染失败</h3><p>' + esc(e && e.message ? e.message : e) + "</p></div>";
      console.error(e);
    }
  }

  function restoreRoute() {
    try {
      var saved = JSON.parse(sessionStorage.getItem("tjDesktopRoute") || "null");
      if (saved && saved.view) {
        route = saved.view; currentTripUuid = saved.tripUuid || null; formTripUuid = saved.formTripUuid || null; searchQuery = saved.q || "";
        if (route === "detail" && !findTrip(currentTripUuid)) route = "trips";
        if (route === "form" && formTripUuid && !findTrip(formTripUuid)) formTripUuid = null;
      }
    } catch (e) {}
  }

  function bindChrome() {
    nav = $("#siteNav");
    if (nav) {
      nav.addEventListener("click", function (e) {
        var a = e.target.closest ? e.target.closest("[data-view]") : null;
        if (!a) return;
        e.preventDefault(); navigate(a.dataset.view);
      });
    }
    var dNew = $("#dNewTrip"); if (dNew) dNew.addEventListener("click", function () { navigate("form", { tripUuid: null }); });
    root.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("[data-view]") : null;
      if (!a) return;
      e.preventDefault();
      if (a.dataset.view === "detail") navigate("detail", { tripUuid: a.dataset.trip }); else navigate(a.dataset.view);
    });
    document.querySelectorAll(".footer [data-view]").forEach(function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); navigate(a.dataset.view); });
    });
    window.addEventListener("scroll", function () { if (nav) nav.classList.toggle("scrolled", window.scrollY > 40); }, { passive: true });
    if (heroTimer) clearInterval(heroTimer);
    heroTimer = setInterval(function () {
      if (route !== "home") return;
      var slides = root.querySelectorAll(".hero-slide"); if (slides.length < 2) return;
      var active = Array.prototype.findIndex.call(slides, function (s) { return s.classList.contains("active"); });
      slides[active].classList.remove("active"); slides[(active + 1) % slides.length].classList.add("active");
    }, 6500);
  }

  function boot() {
    if (navStarted) return;
    navStarted = true;
    root = $("#desktopView");
    bindChrome();
    initLightboxHandlers();
    restoreRoute();
    renderRoute();
    document.body.classList.add("desktop-mode");
  }

  function start() {
    if (window.__TJ_READY) { boot(); return; }
    document.addEventListener("tj-ready", boot, { once: true });
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (window.__TJ_READY) { clearInterval(timer); boot(); }
      else if (tries > 400) clearInterval(timer);
    }, 100);
  }
  start();
})();
