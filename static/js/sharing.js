/* Travel Journal v5 · 共享包 / 完整备份（ZIP + 旧版 JSON 兼容） */
(function () {
  "use strict";

  if (!window.TJ) return;
  var TJ = window.TJ;
  var H = TJ.helpers;
  var el = H.el;
  var profileKey = "profile";
  var lastExportKey = "lastExport";
  var lastImportKey = "lastImport";
  var peerAckKey = "peerAck";

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function stampForFile(ms) {
    var d = new Date(ms || Date.now());
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes());
  }
  function fmtTime(ms) {
    if (!ms) return "—";
    var d = new Date(ms);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function fmtBytes(n) {
    if (n == null) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(1) + " MB";
  }
  function safeName(name) {
    return String(name || "我").replace(/[\\/:*?"<>|\r\n]/g, "_").slice(0, 24) || "我";
  }
  function fileMime(name, fallback) {
    var ext = String(name || "").split(".").pop().toLowerCase();
    return { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" }[ext] || fallback || "application/octet-stream";
  }

  async function getProfile() {
    var p = await TJ.kvGet(profileKey);
    if (!p || typeof p !== "object") p = {};
    if (!p.deviceId) p.deviceId = H.hex32();
    if (!p.name) p.name = "我";
    return p;
  }
  async function saveProfile(p) { await TJ.kvSet(profileKey, p); }
  async function getSyncState() {
    return {
      profile: await getProfile(),
      lastExport: await TJ.kvGet(lastExportKey) || null,
      lastImport: await TJ.kvGet(lastImportKey) || null,
      peerAck: await TJ.kvGet(peerAckKey) || null
    };
  }
  function statusText(st) {
    var out = [];
    out.push("我的名字：" + st.profile.name);
    out.push("上次导出：" + (st.lastExport ? fmtTime(st.lastExport.exportedAt) + (st.lastExport.kind === "share" ? "（共享包）" : "（完整备份）") : "还没有"));
    if (st.lastImport) {
      out.push("上次收到：" + (st.lastImport.sender && st.lastImport.sender.name ? st.lastImport.sender.name : "对方") +
        " · " + fmtTime(st.lastImport.exportedAt || st.lastImport.receivedAt));
    }
    if (st.peerAck) {
      var ackName = st.peerAck.sender && st.peerAck.sender.name ? st.peerAck.sender.name : "对方";
      var mine = st.lastExport && st.peerAck.exportId === st.lastExport.exportId;
      out.push(mine ? ackName + " 已收到我最近一次导出" : ackName + " 最近收到我的导出：" + fmtTime(st.peerAck.exportedAt || 0));
    } else {
      out.push("对方回执：还没有（下次收到对方发来的共享包时会带来回执）");
    }
    return out;
  }

  function statusBlock() {
    var box = el("div", "sync-status");
    box.appendChild(el("div", "sync-status-line", "正在读取同步状态…"));
    return box;
  }
  async function fillStatus(box) {
    if (!box) return;
    var st = await getSyncState();
    box.innerHTML = "";
    statusText(st).forEach(function (line) {
      var row = el("div", "sync-status-line");
      row.textContent = line;
      box.appendChild(row);
    });
  }
  async function refreshStatuses() {
    var boxes = document.querySelectorAll(".sync-status");
    for (var i = 0; i < boxes.length; i++) await fillStatus(boxes[i]);
  }

  /* ---------- 通用弹窗 ---------- */
  var dialog = null, dialogLastFocus = null;
  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("div");
    dialog.id = "tjDialog";
    dialog.className = "tjDialog";
    dialog.hidden = true;
    dialog.innerHTML = '<div class="tjDialog-backdrop" data-tj-close></div>' +
      '<div class="tjDialog-card" role="dialog" aria-modal="true" aria-labelledby="tjDialogTitle">' +
      '<button class="tjDialog-x" type="button" aria-label="关闭" data-tj-close>×</button>' +
      '<h2 id="tjDialogTitle"></h2><div class="tjDialog-body"></div><div class="tjDialog-actions"></div></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener("click", function (e) {
      if (e.target && e.target.getAttribute && e.target.hasAttribute("data-tj-close")) closeDialog();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !dialog.hidden) closeDialog();
    });
    return dialog;
  }
  function openDialog(opts) {
    var d = ensureDialog();
    dialogLastFocus = document.activeElement;
    d.querySelector("#tjDialogTitle").textContent = opts.title || "";
    var body = d.querySelector(".tjDialog-body");
    body.innerHTML = "";
    if (opts.body) body.appendChild(opts.body);
    var actions = d.querySelector(".tjDialog-actions");
    actions.innerHTML = "";
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tjDialog-btn " + (a.kind === "primary" ? "primary" : a.kind === "danger" ? "danger" : "");
      b.textContent = a.label;
      if (a.disabled) b.disabled = true;
      b.addEventListener("click", function () { if (a.onClick) a.onClick(b); });
      actions.appendChild(b);
    });
    d.classList.toggle("wide", !!opts.wide);
    d.hidden = false;
    document.body.classList.add("tjDialog-open");
    document.documentElement.classList.add("tjDialog-open");
    var first = actions.querySelector("button:not(:disabled)") || d.querySelector(".tjDialog-x");
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 0);
  }
  function closeDialog() {
    if (!dialog) return;
    dialog.hidden = true;
    document.body.classList.remove("tjDialog-open");
    document.documentElement.classList.remove("tjDialog-open");
    if (dialogLastFocus && dialogLastFocus.isConnected) {
      try { dialogLastFocus.focus(); } catch (e) {}
    }
    dialogLastFocus = null;
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }
  function selectFile(accept) {
    return new Promise(function (resolve) {
      var input = document.createElement("input");
      input.type = "file"; input.accept = accept || ".zip,.json";
      input.style.position = "fixed"; input.style.left = "-9999px";
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        input.remove();
        resolve(file || null);
      });
      input.addEventListener("cancel", function () {
        input.remove();
        resolve(null);
      });
      document.body.appendChild(input);
      input.click();
    });
  }

  /* ---------- 导出 ---------- */
  function referencedFiles(trips, photos) {
    var names = {};
    trips.forEach(function (t) { if (t.cover) names[t.cover] = true; });
    photos.forEach(function (p) { if (p.filename) names[p.filename] = true; });
    return names;
  }
  async function blobToBytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }
  function bytesToBlob(bytes, mime) { return new Blob([bytes], { type: mime || "application/octet-stream" }); }

  async function buildPackage(kind, selectedTripUuids) {
    if (kind !== "share" && kind !== "backup") throw new Error("导出类型不正确");
    if (!window.fflate) throw new Error("共享包组件未加载，请刷新页面后重试");
    var state = TJ.state;
    var profile = await getProfile();
    var selected = {};
    (selectedTripUuids || []).forEach(function (u) { selected[u] = true; });
    var trips = kind === "share"
      ? state.trips.filter(function (t) { return selected[t.uuid] && t.shared !== false; })
      : state.trips.slice();
    if (kind === "share" && !trips.length) throw new Error("请至少勾选一段共享旅行");
    var tripSet = {};
    trips.forEach(function (t) { tripSet[t.uuid] = true; });
    var photos = state.photos.filter(function (p) { return kind !== "share" || tripSet[p.trip_uuid]; });
    var expenses = state.expenses.filter(function (e) { return kind !== "share" || tripSet[e.trip_uuid]; });
    var tombstones = state.tombstones.slice();
    var needed = referencedFiles(trips, photos);
    var files = {};
    Object.keys(needed).forEach(function (name) { if (state.files[name]) files[name] = state.files[name]; });
    var manifest = {
      app: "travel-journal",
      format: "travel-journal-package-v4",
      version: 4,
      kind: kind,
      exportedAt: H.now(),
      exportId: H.hex32(),
      sender: { deviceId: profile.deviceId, name: profile.name },
      selection: kind === "share" ? trips.map(function (t) { return t.uuid; }) : [],
      ack: await TJ.kvGet(lastImportKey) || null,
      trips: clone(trips),
      photos: clone(photos),
      expenses: clone(expenses),
      tombstones: clone(tombstones),
      files: []
    };
    var entries = {};
    for (var name in files) {
      var f = files[name];
      var bytes = await blobToBytes(f.blob);
      var mime = f.mime || fileMime(name);
      manifest.files.push({ name: name, mime: mime, size: bytes.length });
      entries["files/" + name] = [bytes, { level: 0 }];
    }
    var json = new TextEncoder().encode(JSON.stringify(manifest));
    entries["manifest.json"] = [json, { level: 6 }];
    var readme = new TextEncoder().encode("Travel Journal 共享包 / 备份\n\n请在 Travel Journal v5 的「导入导出 / 备份」页面导入本文件。\n不要直接修改压缩包内的文件。\n");
    entries["README.txt"] = [readme, { level: 6 }];
    var bytesOut = window.fflate.zipSync(entries);
    var blob = new Blob([bytesOut], { type: "application/zip" });
    var label = kind === "share" ? "旅行共享" : "旅行备份";
    var filename = label + "_" + stampForFile(manifest.exportedAt) + "_" + safeName(profile.name) + ".zip";
    var info = { exportId: manifest.exportId, kind: kind, exportedAt: manifest.exportedAt, filename: filename, tripCount: trips.length, byteLength: blob.size };
    await TJ.kvSet(lastExportKey, info);
    return { blob: blob, filename: filename, manifest: manifest, info: info };
  }

  function openExportDialog(kind) {
    var state = TJ.state;
    var body = document.createDocumentFragment();
    body.appendChild(el("p", "tjDialog-lead", kind === "share"
      ? "勾选要分享给对象的旅行。只显示标记为「共享」的旅行；私人旅行不会放进共享包。"
      : "完整备份包含你所有的旅行、照片、账单和删除标记，适合换设备或定期留存。"));
    var sharedTrips = state.trips.filter(function (t) { return t.shared !== false; });
    var checks = [];
    var list = el("div", "tjCheckList");
    if (kind === "share") {
      if (!sharedTrips.length) {
        list.appendChild(el("p", "tjDialog-note", "目前没有共享旅行。请先在旅行编辑页勾选「与对象共享这段旅行」。"));
      } else {
        var allLabel = el("label", "tjCheckRow tjCheckAll");
        var all = document.createElement("input"); all.type = "checkbox"; all.checked = true;
        allLabel.appendChild(all);
        allLabel.appendChild(document.createTextNode("全选共享旅行（" + sharedTrips.length + " 段）"));
        list.appendChild(allLabel);
        sharedTrips.forEach(function (t) {
          var row = el("label", "tjCheckRow");
          var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = true; cb.value = t.uuid;
          checks.push({ input: cb, trip: t });
          row.appendChild(cb);
          row.appendChild(el("span", "tjCheckTitle", t.title));
          row.appendChild(el("span", "tjCheckMeta", H.photoCount(t.uuid) + " 张照片"));
          list.appendChild(row);
        });
        all.addEventListener("change", function () { checks.forEach(function (x) { x.input.checked = all.checked; }); });
      }
      body.appendChild(list);
    } else {
      body.appendChild(el("p", "tjDialog-note", "将导出 " + state.trips.length + " 段旅行、" + state.photos.length + " 张照片、" + state.expenses.length + " 笔账单。"));
    }
    var nameRow = el("label", "tjFieldRow");
    nameRow.appendChild(el("span", "", "我的名字（用于共享包和回执）"));
    var nameInput = document.createElement("input");
    nameInput.type = "text"; nameInput.maxLength = 30; nameInput.placeholder = "例如：小明";
    nameRow.appendChild(nameInput);
    body.appendChild(nameRow);
    getProfile().then(function (p) { nameInput.value = p.name; });
    openDialog({
      title: kind === "share" ? "生成共享包" : "导出完整备份",
      body: body, wide: true,
      actions: [
        { label: "取消", onClick: closeDialog },
        { label: kind === "share" ? "生成共享包" : "生成完整备份", kind: "primary", disabled: kind === "share" && !checks.length, onClick: async function (btn) {
            var selected = checks.filter(function (x) { return x.input.checked; }).map(function (x) { return x.trip.uuid; });
            if (kind === "share" && !selected.length) { alert("请至少选择一段旅行。"); return; }
            btn.disabled = true; btn.textContent = "正在打包…";
            try {
              var p = await getProfile();
              p.name = nameInput.value.trim() || "我";
              await saveProfile(p);
              var pkg = await buildPackage(kind, selected);
              await refreshStatuses();
              openResultDialog(pkg);
            } catch (e) {
              btn.disabled = false; btn.textContent = kind === "share" ? "生成共享包" : "生成完整备份";
              alert("生成失败：" + (e && e.message ? e.message : e));
            }
          } }
      ]
    });
  }

  function openResultDialog(pkg) {
    var body = document.createDocumentFragment();
    body.appendChild(el("p", "tjDialog-lead", pkg.manifest.kind === "share"
      ? "共享包已经生成。把它发给对象；对方在「导入共享包 / 备份」里选择它即可合并。"
      : "完整备份已经生成。建议把它保存到安全的位置；换设备或恢复时再导入。"));
    var info = el("div", "tjFileInfo");
    info.appendChild(el("b", "", pkg.filename));
    info.appendChild(el("span", "", fmtBytes(pkg.blob.size) + " · " + pkg.manifest.trips.length + " 段旅行"));
    body.appendChild(info);
    body.appendChild(el("p", "tjDialog-note", "数据只保存在你的浏览器和这份文件里，不会上传到服务器。"));
    var file = new File([pkg.blob], pkg.filename, { type: "application/zip" });
    var actions = [{ label: "下载文件", kind: "primary", onClick: function () { downloadBlob(pkg.blob, pkg.filename); } }];
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      actions.push({ label: "发送给对象", onClick: async function () {
          try { await navigator.share({ files: [file], title: pkg.filename, text: "Travel Journal 共享包" }); }
          catch (e) { if (e && e.name !== "AbortError") alert("系统分享失败，请使用「下载文件」。"); }
        } });
    }
    actions.push({ label: "完成", onClick: closeDialog });
    openDialog({ title: pkg.manifest.kind === "share" ? "共享文件已生成" : "备份文件已生成", body: body, actions: actions, wide: true });
  }

  /* ---------- 读取 / 预览 / 导入 ---------- */
  async function parsePackage(file) {
    if (!file) throw new Error("没有选择文件");
    var buf = new Uint8Array(await file.arrayBuffer());
    if (!buf.length) throw new Error("文件是空的");
    var isZip = buf[0] === 0x50 && buf[1] === 0x4b;
    var data, files = {};
    if (isZip) {
      if (!window.fflate) throw new Error("共享包组件未加载，请刷新页面后重试");
      var entries = window.fflate.unzipSync(buf);
      var manifestBytes = entries["manifest.json"];
      if (!manifestBytes) throw new Error("压缩包里没有 manifest.json，可能不是 Travel Journal 共享包");
      try { data = JSON.parse(new TextDecoder().decode(manifestBytes)); } catch (e) { throw new Error("manifest.json 无法解析"); }
      var manifestFiles = {};
      (data.files || []).forEach(function (f) { if (f && f.name) manifestFiles[f.name] = f; });
      Object.keys(entries).forEach(function (entry) {
        if (entry.indexOf("files/") !== 0) return;
        var name = entry.slice(6);
        if (!name || name.indexOf("/") >= 0 || name.indexOf("\\") >= 0 || name === "." || name === "..") return;
        var info = manifestFiles[name] || {};
        files[name] = { name: name, blob: bytesToBlob(entries[entry], info.mime || fileMime(name)), mime: info.mime || fileMime(name) };
      });
      if (data.kind !== "share" && data.kind !== "backup") data.kind = "backup";
    } else {
      var text;
      try { text = new TextDecoder().decode(buf).replace(/^\uFEFF/, ""); } catch (e) { throw new Error("文件编码无法识别"); }
      try { data = JSON.parse(text); } catch (e) { throw new Error("文件不是有效的 JSON 或 ZIP 备份"); }
      if (data && data.files && typeof data.files === "object") files = TJ.decodeBackupFiles(data.files);
      data.kind = "backup";
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.trips) || !Array.isArray(data.photos)) {
      throw new Error("文件结构不正确：需要 trips 和 photos 列表");
    }
    var app = String(data.app || "");
    var format = String(data.format || "");
    if (app && app.indexOf("travel-journal") !== 0) throw new Error("这不是 Travel Journal 的备份文件");
    if (format && format.indexOf("travel-journal-") !== 0) throw new Error("备份格式不受支持");
    return {
      data: data, files: files, kind: data.kind === "share" ? "share" : "backup",
      sender: data.sender || (data.app === "travel-journal-desktop" ? { name: "旧版电脑备份" } : { name: "旧版手机备份" }),
      exportedAt: Number(data.exportedAt || data.exported || 0) || 0,
      exportId: data.exportId || null, ack: data.ack || null, filename: file.name, size: buf.length
    };
  }

  function uniqueTombs(list) {
    var map = {};
    (list || []).forEach(function (tb) {
      if (!tb || !tb.uuid || !tb.kind) return;
      var key = tb.kind + ":" + tb.uuid;
      var old = map[key];
      if (!old || H.recTime(tb) > H.recTime(old)) map[key] = tb;
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function deadMaps(tombs) {
    var dead = { trip: {}, photo: {}, expense: {} };
    (tombs || []).forEach(function (tb) {
      if (tb && tb.uuid && tb.kind && dead[tb.kind]) dead[tb.kind][tb.uuid] = true;
    });
    return dead;
  }

  function buildPlan(pkg, mode) {
    var incoming = TJ.normalizeBackup(pkg.data);
    var local = {
      trips: clone(TJ.state.trips), photos: clone(TJ.state.photos), expenses: clone(TJ.state.expenses),
      tombstones: clone(TJ.state.tombstones)
    };
    var localFiles = {};
    Object.keys(TJ.state.files || {}).forEach(function (n) { localFiles[n] = TJ.state.files[n]; });
    var incomingFiles = pkg.files || {};
    var stats = { added: { trips: 0, photos: 0, expenses: 0 }, updated: { trips: 0, photos: 0, expenses: 0 }, removed: { trips: 0, photos: 0, expenses: 0 } };

    if (mode === "overwrite") {
      var dead = deadMaps(incoming.tombstones);
      var trips = incoming.trips.filter(function (t) { return !dead.trip[t.uuid]; });
      var tripSet = {};
      trips.forEach(function (t) { tripSet[t.uuid] = true; });
      var photos = incoming.photos.filter(function (p) { return !dead.photo[p.uuid] && tripSet[p.trip_uuid]; });
      var expenses = incoming.expenses.filter(function (e) { return !dead.expense[e.uuid] && tripSet[e.trip_uuid]; });
      var files = {};
      var needed = referencedFiles(trips, photos);
      Object.keys(needed).forEach(function (n) { if (incomingFiles[n]) files[n] = incomingFiles[n]; });
      var missing = Object.keys(needed).filter(function (n) { return !files[n]; });
      H.fillPhotoSortOrder(photos);
      return {
        mode: mode, final: { trips: trips, photos: photos, expenses: expenses, tombstones: uniqueTombs(incoming.tombstones), files: files },
        stats: stats, totals: { trips: trips.length, photos: photos.length, expenses: expenses.length },
        missingFiles: missing, kind: pkg.kind
      };
    }

    // merge：本地与来件的删除标记都永久生效
    var tombs = uniqueTombs(local.tombstones.concat(incoming.tombstones));
    var dead = deadMaps(tombs);
    var beforeTrips = local.trips.length;
    var trips = local.trips.filter(function (t) { return !dead.trip[t.uuid]; });
    stats.removed.trips += beforeTrips - trips.length;
    var tripSet = {};
    trips.forEach(function (t) { tripSet[t.uuid] = true; });
    var beforePhotos = local.photos.length;
    var photos = local.photos.filter(function (p) { return !dead.photo[p.uuid] && !dead.trip[p.trip_uuid]; });
    stats.removed.photos += beforePhotos - photos.length;
    var beforeExpenses = local.expenses.length;
    var expenses = local.expenses.filter(function (e) { return !dead.expense[e.uuid] && !dead.trip[e.trip_uuid]; });
    stats.removed.expenses += beforeExpenses - expenses.length;

    function mergeRows(base, incomingRows, kind) {
      var out = base.slice();
      var map = {};
      out.forEach(function (r) { map[r.uuid] = r; });
      var added = 0, updated = 0;
      incomingRows.forEach(function (inc) {
        if (!inc || !inc.uuid) return;
        if (dead[kind][inc.uuid]) return;
        if (kind !== "trip" && !tripSet[inc.trip_uuid]) return;
        var old = map[inc.uuid];
        if (!old) {
          var fresh = clone(inc);
          out.push(fresh); map[inc.uuid] = fresh; added++;
        } else if (H.recTime(inc) > H.recTime(old)) {
          Object.assign(old, clone(inc));
          updated++;
        }
      });
      if (kind === "trip") {
        out.forEach(function (t) { if (t.shared === undefined) t.shared = true; });
      }
      return { rows: out, added: added, updated: updated };
    }

    var tr = mergeRows(trips, incoming.trips, "trip"); trips = tr.rows;
    stats.added.trips += tr.added; stats.updated.trips += tr.updated;
    tripSet = {}; trips.forEach(function (t) { tripSet[t.uuid] = true; });
    photos = photos.filter(function (p) { return tripSet[p.trip_uuid]; });
    expenses = expenses.filter(function (e) { return tripSet[e.trip_uuid]; });
    var pr = mergeRows(photos, incoming.photos, "photo"); photos = pr.rows;
    stats.added.photos += pr.added; stats.updated.photos += pr.updated;
    var er = mergeRows(expenses, incoming.expenses, "expense"); expenses = er.rows;
    stats.added.expenses += er.added; stats.updated.expenses += er.updated;
    photos = photos.filter(function (p) { return tripSet[p.trip_uuid]; });
    expenses = expenses.filter(function (e) { return tripSet[e.trip_uuid]; });

    var files = {};
    var needed = referencedFiles(trips, photos);
    Object.keys(needed).forEach(function (n) {
      if (localFiles[n]) files[n] = localFiles[n];
      else if (incomingFiles[n]) files[n] = incomingFiles[n];
    });
    var missing = Object.keys(needed).filter(function (n) { return !files[n]; });
    H.fillPhotoSortOrder(photos);
    return {
      mode: mode, final: { trips: trips, photos: photos, expenses: expenses, tombstones: tombs, files: files },
      stats: stats, totals: { trips: trips.length, photos: photos.length, expenses: expenses.length },
      missingFiles: missing, kind: pkg.kind
    };
  }

  function openImportPreview(pkg) {
    var canOverwrite = pkg.kind === "backup";
    var mode = "merge";
    var backupDone = false;

    function makePanel(plan, error) {
      var panel = document.createDocumentFragment();
      var info = el("div", "tjFileInfo");
      info.appendChild(el("b", "", pkg.filename || "导入文件"));
      info.appendChild(el("span", "", "来源：" + ((pkg.sender && pkg.sender.name) || "未知") +
        " · 导出时间：" + fmtTime(pkg.exportedAt) + " · " + fmtBytes(pkg.size)));
      panel.appendChild(info);
      if (pkg.kind === "share") {
        panel.appendChild(el("p", "tjDialog-note", "这是共享包：只会把里面的旅行和照片合并进来，不会清空你现有的私人数据。"));
      } else {
        panel.appendChild(el("p", "tjDialog-note", "这是完整备份：默认合并；如果选择覆盖，会清空当前浏览器里的全部数据，再用这个备份替换。"));
        var modeRow = el("div", "tjModeRow");
        [["merge", "合并（保留本地较新的记录）"], ["overwrite", "覆盖恢复（清空后替换）"]].forEach(function (it) {
          var lab = el("label", "tjCheckRow");
          var r = document.createElement("input"); r.type = "radio"; r.name = "tjImportMode"; r.value = it[0]; r.checked = it[0] === mode;
          r.addEventListener("change", function () { if (r.checked) { mode = r.value; render(); } });
          lab.appendChild(r); lab.appendChild(document.createTextNode(it[1])); modeRow.appendChild(lab);
        });
        panel.appendChild(modeRow);
      }
      var statsBox = el("div", "tjPreviewStats");
      if (error) {
        statsBox.appendChild(el("p", "tjDialog-error", "无法读取这个文件：" + error.message));
      } else if (mode === "overwrite") {
        statsBox.appendChild(el("p", "tjDialog-lead", "将用这个备份替换全部数据：" + plan.totals.trips + " 段旅行、" + plan.totals.photos + " 张照片、" + plan.totals.expenses + " 笔账单。"));
      } else {
        var s = plan.stats;
        var text = "将新增 " + (s.added.trips + s.added.photos + s.added.expenses) + " 条、更新 " + (s.updated.trips + s.updated.photos + s.updated.expenses) + " 条";
        if (s.removed.trips + s.removed.photos + s.removed.expenses) text += "、移除 " + (s.removed.trips + s.removed.photos + s.removed.expenses) + " 条";
        statsBox.appendChild(el("p", "tjDialog-lead", text + "。"));
        statsBox.appendChild(el("p", "tjDialog-note", "旅行：新增 " + s.added.trips + " / 更新 " + s.updated.trips + " / 移除 " + s.removed.trips +
          "；照片：新增 " + s.added.photos + " / 更新 " + s.updated.photos + " / 移除 " + s.removed.photos +
          "；账单：新增 " + s.added.expenses + " / 更新 " + s.updated.expenses + " / 移除 " + s.removed.expenses + "。"));
        statsBox.appendChild(el("p", "tjDialog-note", "导入后共有 " + plan.totals.trips + " 段旅行、" + plan.totals.photos + " 张照片、" + plan.totals.expenses + " 笔账单。已删除的内容不会被旧备份复活。"));
      }
      if (plan && plan.missingFiles.length) statsBox.appendChild(el("p", "tjDialog-error", "警告：" + plan.missingFiles.length + " 个图片文件在文件中缺失。"));
      panel.appendChild(statsBox);
      panel.appendChild(el("p", "tjDialog-note", "建议导入前先下载当前数据的完整备份。"));
      return panel;
    }

    function render() {
      var plan = null, error = null;
      try { plan = buildPlan(pkg, mode); } catch (e) { error = e; }
      if (error) {
        openDialog({ title: "确认导入", body: makePanel(null, error), actions: [{ label: "关闭", onClick: closeDialog }], wide: true });
        return;
      }
      var actions = [
        { label: backupDone ? "备份已生成" : "先下载当前备份", disabled: backupDone, onClick: async function (btn) {
            btn.disabled = true; btn.textContent = "正在生成备份…";
            try {
              var p = await buildPackage("backup", []);
              downloadBlob(p.blob, p.filename);
              backupDone = true; render();
            } catch (e) {
              btn.disabled = false; btn.textContent = "先下载当前备份";
              alert("备份生成失败：" + (e && e.message ? e.message : e));
            }
          } },
        { label: "取消", onClick: closeDialog },
        { label: mode === "overwrite" ? "确认覆盖导入" : "确认合并导入", kind: mode === "overwrite" ? "danger" : "primary", onClick: async function (btn) {
            if (pkg.kind === "share" && mode === "overwrite") { alert("共享包不能覆盖导入。"); return; }
            if (!backupDone) {
              var warn = mode === "overwrite" ? "尚未下载当前备份。覆盖导入会清空当前数据，确定继续？" : "尚未下载当前备份。仍要继续导入吗？";
              if (!confirm(warn)) return;
            }
            btn.disabled = true; btn.textContent = "正在导入…";
            try { await applyImport(pkg, plan); } catch (e) {
              btn.disabled = false; btn.textContent = mode === "overwrite" ? "确认覆盖导入" : "确认合并导入";
              alert("导入失败：" + (e && e.message ? e.message : e));
            }
          } }
      ];
      openDialog({
        title: canOverwrite ? "确认导入 / 恢复" : "确认合并共享包",
        body: makePanel(plan, null), actions: actions, wide: true
      });
    }
    render();
  }

  async function applyImport(pkg, plan) {
    await TJ.data.applySnapshot(plan.final);
    await TJ.kvSet(lastImportKey, {
      receivedAt: H.now(), filename: pkg.filename, kind: pkg.kind, mode: plan.mode,
      sender: pkg.sender || null, exportedAt: pkg.exportedAt || 0,
      exportId: pkg.exportId || null, ack: pkg.ack || null
    });
    if (pkg.ack) await TJ.kvSet(peerAckKey, Object.assign({ receivedAt: H.now() }, pkg.ack));
    window.setTimeout(function () { window.location.reload(); }, 80);
  }

  async function openImportFlow() {
    var file;
    try { file = await selectFile(".zip,.json,.tjshare"); } catch (e) { return; }
    if (!file) return;
    var loading = el("p", "tjDialog-lead", "正在读取共享包…");
    openDialog({ title: "导入", body: loading, actions: [{ label: "取消", onClick: closeDialog }], wide: true });
    try {
      var pkg = await parsePackage(file);
      openImportPreview(pkg);
    } catch (e) {
      var body = el("p", "tjDialog-error", "导入失败：" + (e && e.message ? e.message : e));
      openDialog({ title: "无法读取文件", body: body, actions: [{ label: "关闭", onClick: closeDialog }], wide: true });
    }
  }

  /* ---------- 界面：手机端设置页 / 电脑端同步页 ---------- */
  function profileRow(container, compact) {
    var row = el("div", "profileRow");
    row.appendChild(el("span", "profileLabel", "我的名字"));
    var input = document.createElement("input");
    input.type = "text"; input.maxLength = 30; input.placeholder = "例如：小明";
    row.appendChild(input);
    var save = el("button", compact ? "profileSave small" : "profileSave", "保存");
    save.type = "button";
    save.addEventListener("click", async function () {
      var p = await getProfile();
      p.name = input.value.trim() || "我";
      await saveProfile(p);
      save.textContent = "已保存";
      setTimeout(function () { save.textContent = "保存"; }, 1400);
      refreshStatuses();
    });
    row.appendChild(save);
    container.appendChild(row);
    getProfile().then(function (p) { input.value = p.name; });
  }
  function photoOption(container) {
    var label = el("label", "photoOpt");
    var input = document.createElement("input");
    input.type = "checkbox";
    label.appendChild(input);
    var text = document.createElement("span");
    text.appendChild(el("b", "", "上传时自动压缩照片"));
    text.appendChild(el("small", "", "最长边 2000px，JPEG 质量约 85%；可以省下大量本地空间和共享包体积。关闭后保留原图。"));
    label.appendChild(text);
    container.appendChild(label);
    TJ.kvGet("settings").then(function (s) { input.checked = !s || s.compressPhotos !== false; });
    input.addEventListener("change", async function () {
      var s = await TJ.kvGet("settings") || {};
      s.compressPhotos = input.checked;
      await TJ.kvSet("settings", s);
    });
  }

  function buildMobilePanel(container) {
    var set = el("div", "set");
    var shareCard = el("div", "card2");
    shareCard.appendChild(el("h3", "", "双人共享"));
    shareCard.appendChild(el("p", "note", "数据只保存在这台设备的浏览器里。生成共享包后发给对象，对方在「导入共享包」里选择它即可合并。"));
    profileRow(shareCard, true);
    shareCard.appendChild(statusBlock());
    var shareBtn = el("button", "big", "生成共享包");
    shareBtn.addEventListener("click", function () { openExportDialog("share"); });
    var importBtn = el("button", "ghost2", "导入共享包 / 备份");
    importBtn.addEventListener("click", openImportFlow);
    shareCard.appendChild(shareBtn); shareCard.appendChild(importBtn);
    shareCard.appendChild(el("p", "note", "只有编辑旅行时勾选了「与对象共享这段旅行」的旅行才会出现在共享包中。"));
    set.appendChild(shareCard);

    var backupCard = el("div", "card2");
    backupCard.appendChild(el("h3", "", "备份与恢复"));
    backupCard.appendChild(el("p", "note", "完整备份包含所有旅行（包括私人旅行）、照片、账单和删除标记；换设备或清浏览器前请先备份。"));
    var backupBtn = el("button", "ghost2", "导出完整备份");
    backupBtn.addEventListener("click", function () { openExportDialog("backup"); });
    backupCard.appendChild(backupBtn);
    var restoreBtn = el("button", "ghost2", "从备份恢复 / 导入旧版 JSON");
    restoreBtn.addEventListener("click", openImportFlow);
    backupCard.appendChild(restoreBtn);
    backupCard.appendChild(el("p", "note", "支持新版 ZIP 共享包，也支持 v4.42 电脑端 / 手机端导出的旧版 JSON 备份。合并导入不会复原已删除的记录；恢复旧备份请选择「覆盖恢复」。"));
    set.appendChild(backupCard);

    var photoCard = el("div", "card2");
    photoCard.appendChild(el("h3", "", "照片上传"));
    photoCard.appendChild(el("p", "note", "只影响之后新上传的照片；已有照片不会被重新压缩。"));
    photoOption(photoCard);
    set.appendChild(photoCard);

    var about = el("div", "card2");
    about.appendChild(el("h3", "", "关于"));
    about.appendChild(el("p", "note", "Travel Journal v5.0 双人共享版 · 纯静态网页，数据保存在 IndexedDB。没有云端数据库，也不会上传照片。请定期导出完整备份。"));
    set.appendChild(about);
    container.appendChild(set);
    refreshStatuses();
  }

  function buildDesktopCard(title, eyebrow, desc, buttons) {
    var card = el("section", "share-card");
    card.appendChild(el("p", "eyebrow", eyebrow));
    card.appendChild(el("h2", "", title));
    card.appendChild(el("p", "share-desc", desc));
    var actions = el("div", "share-actions");
    buttons.forEach(function (b) {
      var button = document.createElement("button");
      button.type = "button"; button.className = b.className || "btn btn-ghost btn-small";
      button.textContent = b.label;
      if (b.onClick) button.addEventListener("click", b.onClick);
      actions.appendChild(button);
    });
    card.appendChild(actions);
    return card;
  }

  function renderDesktopPage(container) {
    container.innerHTML = "";
    var cover = el("section", "page-cover compact");
    var img = document.createElement("img");
    img.src = "./static/img/cover/form.jpg"; img.alt = "青绿丘陵";
    cover.appendChild(img);
    cover.appendChild(el("div", "page-cover-overlay"));
    var inner = el("div", "page-cover-inner");
    inner.appendChild(el("p", "eyebrow", "BACKUP & SHARE"));
    inner.appendChild(el("h1", "", "导入导出 / 同步"));
    inner.appendChild(el("p", "lead", "两个人，各自保留一份数据，用共享包互相送达。"));
    cover.appendChild(inner);
    container.appendChild(cover);
    var page = el("div", "page-body tight");
    page.appendChild(el("p", "lead share-lead", "没有服务器，也没有云端数据库。我的名字、上次导出和回执只保存在当前浏览器里；你和对象通过 ZIP 共享包交换旅行、照片和账单。"));
    var statusWrap = el("section", "share-card share-status-card");
    statusWrap.appendChild(el("p", "eyebrow", "SYNC STATUS"));
    statusWrap.appendChild(el("h2", "", "同步状态"));
    var statusBox = statusBlock();
    statusWrap.appendChild(statusBox);
    profileRow(statusWrap, false);
    page.appendChild(statusWrap);
    var grid = el("div", "share-grid");
    grid.appendChild(buildDesktopCard("共享给对象", "SHARED TRIPS", "勾选共享旅行生成 ZIP 共享包。只包含标记为共享的旅行，私人旅行不会进入共享包。", [
      { label: "生成共享包", className: "btn btn-gold btn-small", onClick: function () { openExportDialog("share"); } },
      { label: "导入共享包", onClick: openImportFlow }
    ]));
    grid.appendChild(buildDesktopCard("备份与恢复", "LOCAL BACKUP", "完整备份包含所有旅行（包括私人旅行）、照片、账单和删除标记。支持 v4.42 旧版 JSON 备份导入。", [
      { label: "导出完整备份", onClick: function () { openExportDialog("backup"); } },
      { label: "从备份恢复", onClick: openImportFlow }
    ]));
    page.appendChild(grid);
    var photoCard = el("section", "share-card share-status-card");
    photoCard.appendChild(el("p", "eyebrow", "PHOTO SETTINGS"));
    photoCard.appendChild(el("h2", "", "照片上传"));
    photoCard.appendChild(el("p", "share-desc", "只影响之后新上传的照片；已有照片不会被重新压缩。"));
    photoOption(photoCard);
    page.appendChild(photoCard);
    var steps = el("div", "share-steps");
    [["01", "勾选共享旅行", "先生成共享包"], ["02", "发给对象", "微信 / 隔空投送 / 文件"], ["03", "对方导入", "选择 ZIP 并合并"]].forEach(function (s) {
      var item = el("div", "share-step");
      item.appendChild(el("span", "share-step-no", s[0]));
      item.appendChild(el("b", "", s[1]));
      item.appendChild(el("small", "", s[2]));
      steps.appendChild(item);
    });
    page.appendChild(steps);
    page.appendChild(el("p", "muted share-note", "共享包不会上传到任何服务器。请通过你信任的渠道发送；如果旅行里包含隐私照片，请只分享给对象。旧备份里的删除标记会让已删除内容保持删除；要恢复旧备份请选择「覆盖恢复」。"));
    container.appendChild(page);
    refreshStatuses();
  }

  window.TJShare = {
    getProfile: getProfile,
    saveProfile: saveProfile,
    openExportDialog: openExportDialog,
    openImportFlow: openImportFlow,
    openImportPreview: openImportPreview,
    renderMobilePanel: buildMobilePanel,
    renderDesktopPage: renderDesktopPage,
    refreshStatuses: refreshStatuses,
    parsePackage: parsePackage,
    buildPlan: buildPlan,
    buildPackage: buildPackage
  };
})();
