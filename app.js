(() => {
  "use strict";

  const KEY = "takken_app_v1";
  const CATS = window.CATEGORIES;
  const QS = window.QUESTIONS;
  const catOf = Object.fromEntries(CATS.map(c => [c.id, c]));
  const qById = Object.fromEntries(QS.map(q => [q.id, q]));
  const app = document.getElementById("app");

  // ───── 保存データ ─────
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && d.hist) return d;
    } catch (e) { /* 壊れていたら初期化 */ }
    return { v: 1, hist: {}, sessions: [], examDate: defaultExamDate() };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(store)); }
  // 宅建試験は例年10月の第3日曜日。正式日程は毎年6月頃に公表される
  function defaultExamDate() {
    const now = new Date();
    let y = now.getFullYear();
    const third = yr => {
      const d = new Date(yr, 9, 1);
      const firstSun = 1 + ((7 - d.getDay()) % 7);
      return new Date(yr, 9, firstSun + 14);
    };
    if (third(y) < now) y += 1;
    const d = third(y);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  let store = load();

  // 間隔をあけた復習：正解するたびに次の出題までの日数をのばし、間違えたらその場で復習対象に戻す
  const DAY = 86400000;
  const IV = [0, 1, 3, 7, 14, 30, 60];
  function record(id, correct) {
    const h = store.hist[id] || { n: 0, c: 0 };
    h.n += 1;
    if (correct) h.c += 1;
    if (h.box == null) h.box = h.last === true ? 1 : 0;
    h.box = correct ? Math.min(h.box + 1, IV.length - 1) : 0;
    h.last = correct;
    h.t = Date.now();
    h.due = h.t + IV[h.box] * DAY;
    store.hist[id] = h;
    save();
  }
  // 以前の記録（due なし）は、最後に間違えたものは今すぐ、正解したものは1日後を期限とみなす
  function dueAt(h) { return h.due != null ? h.due : (h.last === false ? h.t : h.t + DAY); }
  const isDue = id => { const h = store.hist[id]; return !!h && dueAt(h) <= Date.now(); };

  // ───── 集計 ─────
  function statsFor(filter) {
    const qs = QS.filter(filter);
    let n = 0, c = 0, seen = 0, wrongNow = 0;
    qs.forEach(q => {
      const h = store.hist[q.id];
      if (!h) return;
      seen++; n += h.n; c += h.c;
      if (h.last === false) wrongNow++;
    });
    return { total: qs.length, seen, n, c, rate: n ? c / n : null, wrongNow };
  }
  function topicStats() {
    const map = {};
    QS.forEach(q => {
      const k = q.cat + "|" + q.topic;
      const h = store.hist[q.id];
      map[k] = map[k] || { cat: q.cat, topic: q.topic, n: 0, c: 0, total: 0 };
      map[k].total++;
      if (h) { map[k].n += h.n; map[k].c += h.c; }
    });
    return Object.values(map);
  }
  const pct = r => r == null ? "—" : Math.round(r * 100) + "%";

  // ───── 出題条件 ─────
  const setup = { cat: "all", mode: QS.some(q => isDue(q.id)) ? "due" : "random", count: 10, fmt: "ox" };
  const FMT = { ox: "○×", mc: "4択", cnt: "個数問題", exam: "本番模試" };
  // 本番模試：本試験の出題順（権利→法令→税その他→業法）と配点で50問。個数問題は約2割（令和7年度は11問）
  const EXAM_ORDER = ["kenri", "horei", "zei", "gyoho"];
  const EXAM_MIN = 120;
  const CNT_RATE = 0.2;

  function pool(opt) {
    let qs = QS.filter(q => !opt.cat || opt.cat === "all" || q.cat === opt.cat);
    if (opt.topic) qs = qs.filter(q => q.topic === opt.topic);
    if (opt.mode === "unseen") qs = qs.filter(q => !store.hist[q.id]);
    if (opt.mode === "wrong") qs = qs.filter(q => store.hist[q.id] && store.hist[q.id].last === false);
    if (opt.mode === "due") qs = qs.filter(q => isDue(q.id));
    return qs;
  }

  // 4択・個数問題は、一問一答の記述を4つ組み合わせて作る（同じ論点 → 同じ分野 → 全分野の順に集める）
  function buildSet(seed, kind, opt, used) {
    const tiers = [x => x.cat === seed.cat && x.topic === seed.topic, x => x.cat === seed.cat && x.topic !== seed.topic];
    if (!opt.cat || opt.cat === "all") tiers.push(x => x.cat !== seed.cat);
    const gather = (cond, avoidUsed) => tiers.flatMap(f => shuffle(QS.filter(x =>
      x.id !== seed.id && f(x) && cond(x) && !(avoidUsed && used.has(x.id)))));
    const pick = cond => { const a = gather(cond, true); return a.length >= 3 ? a : gather(cond, false); };
    let items, extra = {};
    if (kind === "mc") {
      // 記述が正しければ「正しいものはどれか」、誤りなら「誤っているものはどれか」にして、seed を正解にする
      const others = pick(x => x.a === !seed.a);
      if (others.length < 3) return null;
      items = shuffle([seed, ...others.slice(0, 3)]);
      extra = { key: seed.id, ask: seed.a ? "正しいもの" : "誤っているもの" };
    } else {
      const others = pick(() => true);
      if (others.length < 3) return null;
      items = shuffle([seed, ...others.slice(0, 3)]);
    }
    items.forEach(x => used.add(x.id));
    return { kind, items, ...extra };
  }
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ───── 画面共通 ─────
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 解説中の【改正】をバッジ表示にする
  const fmtEx = s => esc(s).replace("【改正】", '<span class="kaisei">法改正</span>');
  let tab = "home";
  function setTab(t) {
    tab = t;
    stopTimer();
    document.querySelectorAll("#tabbar button").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
    document.body.classList.remove("in-quiz");
    render();
    window.scrollTo(0, 0);
  }
  document.getElementById("tabbar").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) setTab(b.dataset.tab);
  });
  function render() {
    if (tab === "home") renderHome();
    else if (tab === "stats") renderStats();
    else renderSettings();
  }

  // ───── ホーム（演習の設定） ─────
  function renderHome() {
    const all = statsFor(() => true);
    const avail = pool(setup).length;
    const chip = (group, val, label, extra = "") =>
      `<button class="chip ${setup[group] === val ? "on" : ""}" data-g="${group}" data-v="${val}">${label}${extra}</button>`;
    const inCat = q => setup.cat === "all" || q.cat === setup.cat;
    const wrongCount = statsFor(inCat).wrongNow;
    const dueCount = QS.filter(q => inCat(q) && isDue(q.id)).length;
    const n = setup.count ? Math.min(setup.count, avail) : avail;
    const unit = setup.fmt === "ox" ? "問" : "セット";
    const fmtNote = {
      ox: "記述が正しいか誤りかを1問ずつ答えます",
      mc: "4つの記述から、正しいもの（または誤っているもの）を1つ選びます",
      cnt: "4つの記述をすべて○×で判断し、全部合っていれば正解です（本試験の個数問題と同じく、1つでも間違えると0点）",
      exam: `本試験と同じ配分（${EXAM_ORDER.map(id => catOf[id].name + catOf[id].exam).join("・")}）で50問、制限時間${EXAM_MIN / 60}時間。4択と個数問題が混ざります。解答中は正誤を表示せず、最後にまとめて採点します`,
    }[setup.fmt];
    const isExam = setup.fmt === "exam";

    app.innerHTML = `
      <h1>宅建 一問一答</h1>
      <p class="lead">○×・4択・個数問題で、苦手な論点を見つける</p>
      <div class="card" style="margin-top:16px">
        <div class="row between">
          <span class="muted">回答済み ${all.seen} / ${all.total}問</span>
          <span class="muted num">正答率 ${pct(all.rate)}</span>
        </div>
        ${dueCount ? `<div class="duebox">今日の復習 <b class="num">${dueCount}</b>問</div>` : ""}
      </div>

      <h2>形式</h2>
      <div class="chips">
        ${Object.entries(FMT).map(([k, v]) => chip("fmt", k, v)).join("")}
      </div>
      <div class="muted" style="margin-top:6px">${fmtNote}</div>
      ${isExam ? "" : `
      <h2>分野</h2>
      <div class="chips">
        ${chip("cat", "all", "全分野")}
        ${CATS.map(c => chip("cat", c.id, c.name)).join("")}
      </div>

      <h2>出題</h2>
      <div class="chips">
        ${chip("mode", "due", "今日の復習", `<small>${dueCount}</small>`)}
        ${chip("mode", "random", "ランダム")}
        ${chip("mode", "unseen", "未回答のみ")}
        ${chip("mode", "wrong", "間違えた問題", `<small>${wrongCount}</small>`)}
      </div>

      <h2>問題数</h2>
      <div class="chips">
        ${chip("count", 10, "10" + unit)}
        ${chip("count", 20, "20" + unit)}
        ${chip("count", 0, "すべて")}
      </div>`}

      <div style="margin-top:26px">
        <button class="btn" id="start" ${avail || isExam ? "" : "disabled"}>
          ${isExam ? `模試を始める（50問・${EXAM_MIN / 60}時間）` : avail ? `始める（${setup.count || setup.fmt === "ox" ? n + unit : "すべて"}）` : "該当する問題がありません"}
        </button>
      </div>
    `;
    app.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => {
      const v = b.dataset.v;
      setup[b.dataset.g] = b.dataset.g === "count" ? Number(v) : v;
      renderHome();
    }));
    const st = document.getElementById("start");
    if (isExam) st.addEventListener("click", startExam);
    else if (avail) st.addEventListener("click", () => startQuiz({ ...setup }));
  }

  // ───── 出題 ─────
  let quiz = null;
  function startQuiz(opt, fixedList) {
    const fmt = fixedList ? "ox" : (opt.fmt || "ox");
    let list = fixedList || shuffle(pool(opt));
    if (fmt !== "ox") {
      // 復習・間違えた問題を優先して「正解の記述（seed）」にし、4つ組のセットを作る
      const used = new Set(), sets = [];
      for (const seed of list) {
        if (opt.count && sets.length >= opt.count) break;
        if (used.has(seed.id)) continue;
        const s = buildSet(seed, fmt, opt, used);
        if (s) sets.push(s);
      }
      list = sets;
    } else if (!fixedList && opt.count) list = list.slice(0, opt.count);
    if (!list.length) return;
    quiz = { list, i: 0, results: [], answered: false, fmt };
    document.body.classList.add("in-quiz");
    renderQuestion();
    window.scrollTo(0, 0);
  }
  // ───── 本番模試 ─────
  function startExam() {
    const used = new Set(), sets = [];
    EXAM_ORDER.forEach(cid => {
      let got = 0;
      for (const seed of shuffle(QS.filter(q => q.cat === cid))) {
        if (got >= catOf[cid].exam) break;
        if (used.has(seed.id)) continue;
        const s = buildSet(seed, Math.random() < CNT_RATE ? "cnt" : "mc", { cat: cid }, used);
        if (s) { sets.push(s); got++; }
      }
    });
    quiz = { list: sets, i: 0, results: [], answered: false, fmt: "exam", exam: { end: Date.now() + EXAM_MIN * 60000 } };
    document.body.classList.add("in-quiz");
    renderQuestion();
    window.scrollTo(0, 0);
    startTimer();
  }
  let timer = null;
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
  function startTimer() {
    stopTimer();
    timer = setInterval(() => {
      if (!quiz || !quiz.exam) return stopTimer();
      const left = quiz.exam.end - Date.now();
      const el = document.getElementById("clock");
      if (el) { el.textContent = clockText(left); el.classList.toggle("hurry", left < 10 * 60000); }
      if (left <= 0) finishExam(true);
    }, 1000);
  }
  const clockText = ms => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `残り ${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  // 解答を確定して記録する（模試では「次へ」を押したときに確定。未解答は0点）
  function commitExam(s) {
    const base = { set: true, kind: s.kind, cat: s.items[0].cat, ids: s.items.map(x => x.id) };
    if (s.kind === "mc" && s.pick != null) {
      const picked = s.items[s.pick];
      const ok = picked.id === s.key;
      record(s.key, ok);
      if (!ok) record(picked.id, false);
      quiz.results.push({ ...base, ok, miss: ok ? [] : [s.key, picked.id], pick: s.pick, keyIdx: s.items.findIndex(x => x.id === s.key) });
    } else if (s.kind === "cnt" && s.marks && Object.keys(s.marks).length === s.items.length) {
      const miss = [];
      s.items.forEach((q, i) => { const good = s.marks[i] === q.a; record(q.id, good); if (!good) miss.push(q.id); });
      quiz.results.push({ ...base, ok: !miss.length, miss });
    } else {
      quiz.results.push({ ...base, ok: false, miss: [], skipped: true });
    }
  }
  function finishExam(timeUp) {
    stopTimer();
    for (let j = quiz.results.length; j < quiz.list.length; j++) {
      const s = quiz.list[j];
      quiz.results.push({ set: true, kind: s.kind, cat: s.items[0].cat, ids: s.items.map(x => x.id), ok: false, miss: [], skipped: true });
    }
    quiz.timeUp = timeUp;
    quiz.exam.used = Math.min(EXAM_MIN * 60000, EXAM_MIN * 60000 - (quiz.exam.end - Date.now()));
    renderResult();
  }

  function quizHead() {
    return `
      <div class="qhead">
        <button class="link" id="quit">← ${quiz.exam ? "終了して採点" : "やめる"}</button>
        ${quiz.exam ? `<span class="clock num" id="clock">${clockText(quiz.exam.end - Date.now())}</span>` : ""}
        <span class="muted num">${quiz.i + 1} / ${quiz.list.length}</span>
      </div>
      <div class="progress"><i style="width:${(quiz.i / quiz.list.length) * 100}%"></i></div>`;
  }
  function bindQuit() {
    document.getElementById("quit").addEventListener("click", () => {
      if (quiz.exam) finishExam(false);
      else if (quiz.results.length) renderResult(); else setTab("home");
    });
  }
  function nextButton() {
    const last = quiz.i === quiz.list.length - 1;
    return { html: `<div style="margin-top:16px"><button class="btn" id="next">${last ? "結果を見る" : "次へ"}</button></div>`,
      bind: () => document.getElementById("next").addEventListener("click", () => {
        if (last) return renderResult();
        quiz.i++; quiz.answered = false;
        renderQuestion();
        window.scrollTo(0, 0);
      }) };
  }
  const LBL = { mc: ["1", "2", "3", "4"], cnt: ["ア", "イ", "ウ", "エ"] };
  const KANJI = ["なし", "一つ", "二つ", "三つ", "四つ"];

  function renderSet(s) {
    const cats = [...new Set(s.items.map(x => x.cat))];
    const topics = [...new Set(s.items.map(x => x.topic))];
    const c = catOf[cats[0]];
    const head = s.kind === "mc"
      ? `次の記述のうち、<b>${s.ask}</b>はどれか。`
      : `次の記述ア〜エのうち、<b>正しいものはいくつあるか</b>。すべての記述を○×で判断してください。`;
    app.innerHTML = `
      ${quizHead()}
      <div>
        <span class="tag" style="background:${cats.length > 1 ? "#555" : c.color}">${cats.length > 1 ? "複数分野" : c.name}</span><span class="topic">${FMT[s.kind]}・${esc(topics.length > 1 ? topics.slice(0, 2).join("／") + (topics.length > 2 ? " ほか" : "") : topics[0])}</span>
      </div>
      <div class="card sethead">${head}</div>
      <div class="chs">
        ${s.items.map((q, i) => s.kind === "mc"
          ? `<button class="ch" data-i="${i}"><span class="no">${LBL.mc[i]}</span><span class="tx">${esc(q.q)}</span></button>`
          : `<div class="ch cnt" data-i="${i}"><span class="no">${LBL.cnt[i]}</span><span class="tx">${esc(q.q)}</span>
              <span class="ox"><button data-v="1" aria-label="正しい">○</button><button data-v="0" aria-label="誤り">×</button></span></div>`).join("")}
      </div>
      ${quiz.exam ? `<div style="margin-top:14px"><button class="btn" id="exnext">${quiz.i === quiz.list.length - 1 ? "採点する" : "次へ"}</button></div>`
        : s.kind === "cnt" ? `<div style="margin-top:14px"><button class="btn" id="judge" disabled>解答する</button></div>` : ""}
      <div id="fb"></div>
    `;
    bindQuit();
    if (quiz.exam) {
      // 模試：選んでも正誤は出さない。「次へ」で確定（選ばずに進むと未解答＝0点）
      s.marks = {};
      if (s.kind === "mc") {
        app.querySelectorAll(".ch").forEach(b => b.addEventListener("click", () => {
          s.pick = Number(b.dataset.i);
          app.querySelectorAll(".ch").forEach(x => x.classList.toggle("sel", x === b));
        }));
      } else {
        app.querySelectorAll(".ch.cnt").forEach(row => row.querySelectorAll(".ox button").forEach(b => b.addEventListener("click", () => {
          s.marks[row.dataset.i] = b.dataset.v === "1";
          row.querySelectorAll(".ox button").forEach(x => x.classList.toggle("on", x === b));
        })));
      }
      document.getElementById("exnext").addEventListener("click", () => {
        commitExam(s);
        if (quiz.i === quiz.list.length - 1) return finishExam(false);
        quiz.i++;
        renderQuestion();
        window.scrollTo(0, 0);
      });
      return;
    }
    if (s.kind === "mc") {
      app.querySelectorAll(".ch").forEach(b => b.addEventListener("click", () => answerMC(s, Number(b.dataset.i))));
    } else {
      s.marks = {};
      const judge = document.getElementById("judge");
      app.querySelectorAll(".ch.cnt").forEach(row => row.querySelectorAll(".ox button").forEach(b => b.addEventListener("click", () => {
        if (quiz.answered) return;
        s.marks[row.dataset.i] = b.dataset.v === "1";
        row.querySelectorAll(".ox button").forEach(x => x.classList.toggle("on", x === b));
        judge.disabled = Object.keys(s.marks).length < s.items.length;
      })));
      judge.addEventListener("click", () => answerCnt(s));
    }
  }
  function setFeedback(s, ok, verdict, sub, mine) {
    const nb = nextButton();
    document.getElementById("fb").innerHTML = `
      <div class="feedback ${ok ? "ok" : "ng"}">
        <div class="verdict">${ok ? "正解" : "不正解"}　<span class="num">${verdict}</span></div>
        ${sub ? `<div class="muted" style="margin-top:4px">${sub}</div>` : ""}
      </div>
      <div class="fbitems">
        ${s.items.map((q, i) => `<div class="fbitem">
          <div class="row between"><b>${LBL[s.kind][i]}　答え <span class="${q.a ? "okc" : "ngc"}">${q.a ? "○" : "×"}</span></b>
            ${mine && mine[i] != null ? `<span class="muted ${mine[i] === q.a ? "" : "ngc"}">あなた：${mine[i] ? "○" : "×"}</span>` : ""}</div>
          <p>${fmtEx(q.ex)}</p>
          ${DETAILS[q.id] ? `<button class="more" data-id="${q.id}">詳しい解説 ›</button>` : ""}
        </div>`).join("")}
      </div>
      ${nb.html}`;
    app.querySelectorAll(".fbitem .more").forEach(b => b.addEventListener("click", () => openDetail(b.dataset.id)));
    nb.bind();
    document.getElementById("fb").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function answerMC(s, idx) {
    if (quiz.answered) return;
    quiz.answered = true;
    const picked = s.items[idx];
    const ok = picked.id === s.key;
    // 正解の記述を見抜けたか／選んだ記述を取り違えたかを、一問一答の記録にも反映する
    record(s.key, ok);
    const miss = ok ? [] : [s.key, picked.id];
    if (!ok) record(picked.id, false);
    quiz.results.push({ set: true, kind: "mc", ok, ids: s.items.map(x => x.id), miss });
    const keyIdx = s.items.findIndex(x => x.id === s.key);
    app.querySelectorAll(".ch").forEach((b, i) => {
      b.disabled = true;
      if (i === keyIdx) b.classList.add("right");
      else if (i === idx) b.classList.add("wrong");
    });
    setFeedback(s, ok, `答え：${LBL.mc[keyIdx]}`, ok ? "" : `あなたの解答：${LBL.mc[idx]}`);
  }
  function answerCnt(s) {
    if (quiz.answered) return;
    quiz.answered = true;
    const mine = s.items.map((q, i) => s.marks[i]);
    const miss = [];
    s.items.forEach((q, i) => { const good = mine[i] === q.a; record(q.id, good); if (!good) miss.push(q.id); });
    const ok = miss.length === 0;
    quiz.results.push({ set: true, kind: "cnt", ok, ids: s.items.map(x => x.id), miss });
    const trueN = s.items.filter(q => q.a).length, myN = mine.filter(Boolean).length;
    app.querySelectorAll(".ch.cnt").forEach((row, i) => {
      row.classList.add(mine[i] === s.items[i].a ? "right" : "wrong");
      row.querySelectorAll("button").forEach(b => b.disabled = true);
    });
    document.getElementById("judge").remove();
    setFeedback(s, ok, `正しいもの：${KANJI[trueN]}`, ok ? "" : `あなたの判断では${KANJI[myN]}（${miss.length}つの記述を取り違え）`, mine);
  }

  function renderQuestion() {
    const q = quiz.list[quiz.i];
    if (q.kind) return renderSet(q);
    const c = catOf[q.cat];
    app.innerHTML = `
      <div class="qhead">
        <button class="link" id="quit">← やめる</button>
        <span class="muted num">${quiz.i + 1} / ${quiz.list.length}</span>
      </div>
      <div class="progress"><i style="width:${(quiz.i / quiz.list.length) * 100}%"></i></div>
      <div>
        <span class="tag" style="background:${c.color}">${c.name}</span><span class="topic">${esc(q.topic)}</span>
      </div>
      <div class="card qtext" style="margin-top:10px">${esc(q.q)}</div>
      <div class="answers">
        <button class="ans o" data-a="1"><span class="mark">○</span><span class="lbl">正しい</span></button>
        <button class="ans x" data-a="0"><span class="mark">×</span><span class="lbl">誤り</span></button>
      </div>
      <div id="fb"></div>
    `;
    document.getElementById("quit").addEventListener("click", () => {
      if (quiz.results.length) renderResult(); else setTab("home");
    });
    app.querySelectorAll(".ans").forEach(b => b.addEventListener("click", () => answer(b.dataset.a === "1", b)));
  }
  function answer(choice, btn) {
    if (quiz.answered) return;
    quiz.answered = true;
    const q = quiz.list[quiz.i];
    const ok = choice === q.a;
    record(q.id, ok);
    quiz.results.push({ id: q.id, ok });
    app.querySelectorAll(".ans").forEach(b => b.disabled = true);
    btn.classList.add("picked");
    const last = quiz.i === quiz.list.length - 1;
    document.getElementById("fb").innerHTML = `
      <div class="feedback ${ok ? "ok" : "ng"}">
        <div class="verdict">${ok ? "正解" : "不正解"}　<span class="num">答え：${q.a ? "○" : "×"}</span></div>
        <p>${fmtEx(q.ex)}</p>
        ${DETAILS[q.id] ? `<button class="more" id="more">詳しい解説 ›</button>` : ""}
      </div>
      <div style="margin-top:16px"><button class="btn" id="next">${last ? "結果を見る" : "次へ"}</button></div>
    `;
    const more = document.getElementById("more");
    if (more) more.addEventListener("click", () => openDetail(q.id));
    document.getElementById("next").addEventListener("click", () => {
      if (last) return renderResult();
      quiz.i++; quiz.answered = false;
      renderQuestion();
      window.scrollTo(0, 0);
    });
    document.getElementById("fb").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function renderResult() {
    stopTimer();
    const r = quiz.results;
    const c = r.filter(x => x.ok).length;
    store.sessions.push({ t: Date.now(), n: r.length, c, f: quiz.fmt });
    if (store.sessions.length > 200) store.sessions = store.sessions.slice(-200);
    save();
    // もう一度解く対象：○×で間違えた問題＋4択・個数問題で取り違えた記述（○×で出し直す）
    const wrongIds = [...new Set(r.flatMap(x => x.set ? x.miss : (x.ok ? [] : [x.id])))];
    const wrong = wrongIds.map(id => qById[id]);
    const li = (id, mark, cls) => `<li class="tap${cls ? " " + cls : ""}" data-id="${id}"><span class="m ${mark === "○" ? "ok" : mark === "×" ? "ng" : ""}">${mark}</span><span style="flex:1">${esc(qById[id].q)}</span><span class="chev">›</span></li>`;
    const ex = quiz.exam;
    const note = x => x.skipped ? "・未解答" : x.kind === "mc" && ex ? `・答え${LBL.mc[x.keyIdx]}／あなた${LBL.mc[x.pick]}` : "";
    const rows = r.map((x, i) => !x.set ? li(x.id, x.ok ? "○" : "×")
      : `<li class="sethd"><span class="m ${x.ok ? "ok" : "ng"}">${x.ok ? "○" : "×"}</span><span style="flex:1">第${i + 1}問（${FMT[x.kind]}${note(x)}）</span></li>`
        + x.ids.map(id => li(id, x.miss.includes(id) ? "×" : "", "sub")).join("")).join("");
    const examCard = !ex ? "" : `
      <div class="card" style="margin-top:12px">
        <div class="row between"><b>判定の目安</b><span class="muted num">所要 ${Math.round(ex.used / 60000)}分${quiz.timeUp ? "（時間切れ）" : ""}</span></div>
        <div style="margin-top:6px">${c >= 37 ? "合格圏" : c >= 33 ? "ボーダー付近" : "合格点に届いていません"}　<span class="muted">（合格点は令和7年度33点・令和6年度37点・令和5年度36点）</span></div>
        <ul class="list" style="margin-top:6px">
          ${EXAM_ORDER.map(cid => {
            const xs = r.filter(x => x.cat === cid), k = xs.filter(x => x.ok).length;
            return `<li><span style="flex:1"><span class="tag" style="background:${catOf[cid].color};font-size:11px">${catOf[cid].name}</span></span><span class="num"><b>${k}</b> / ${xs.length}</span><span class="num muted" style="width:48px;text-align:right">${pct(xs.length ? k / xs.length : null)}</span></li>`;
          }).join("")}
        </ul>
        ${r.some(x => x.skipped) ? `<div class="muted" style="margin-top:6px">未解答 ${r.filter(x => x.skipped).length}問は0点として採点しています</div>` : ""}
      </div>`;
    app.innerHTML = `
      <div class="card score">
        <div class="muted">${ex ? "本番模試の結果" : "今回の結果"}</div>
        <div class="big num">${c}<span style="font-size:22px"> / ${r.length}${ex ? "点" : ""}</span></div>
        <div class="muted num">正答率 ${pct(r.length ? c / r.length : null)}</div>
      </div>
      ${examCard}
      <h2>回答した問題</h2>
      <div class="card" style="padding:4px 14px">
        <ul class="list">
          ${rows}
        </ul>
      </div>
      <div style="margin-top:22px">
        ${wrong.length ? `<button class="btn" id="retry">間違えた${wrong.length}問を○×でもう一度</button>` : ""}
        <button class="btn ghost" id="home">ホームへ戻る</button>
      </div>
    `;
    app.querySelectorAll("li.tap").forEach(li => li.addEventListener("click", () => openDetail(li.dataset.id)));
    if (wrong.length) document.getElementById("retry").addEventListener("click", () => startQuiz({}, shuffle(wrong)));
    document.getElementById("home").addEventListener("click", () => setTab("home"));
    window.scrollTo(0, 0);
  }

  // ───── 詳しい解説（画面の上に重ねて表示し、閉じると元の画面に戻る） ─────
  const DETAILS = window.DETAILS || {};
  const LAWS = window.LAWS || {};
  const artLabel = a => "第" + a.split("_")[0] + "条" + a.split("_").slice(1).map(n => "の" + n).join("");
  function lawLink([key, art]) {
    const L = LAWS[key];
    if (!L) return "";
    const url = `https://laws.e-gov.go.jp/law/${L.id}` + (art ? `#Mp-At_${art}` : "");
    return `<a class="lawlink" href="${url}" target="_blank" rel="noopener">${esc(L.name)}${art ? " " + artLabel(art) : ""}<span>e-Gov ↗</span></a>`;
  }
  function openDetail(id) {
    const q = qById[id];
    const d = DETAILS[id] || {};
    const c = catOf[q.cat];
    const h = store.hist[id];
    const same = QS.filter(x => x.cat === q.cat && x.topic === q.topic);
    const sec = (label, text, cls = "") => text ? `<div class="dsec ${cls}"><div class="dlabel">${label}</div><p>${fmtEx(text)}</p></div>` : "";
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML = `
      <div class="ovin">
        <div class="qhead"><button class="link" data-close>← 戻る</button><span class="muted">詳しい解説</span></div>
        <div><span class="tag" style="background:${c.color}">${c.name}</span><span class="topic">${esc(q.topic)}</span></div>
        <div class="card" style="margin-top:10px">
          <div>${esc(q.q)}</div>
          <div class="ansline">答え <b class="${q.a ? "okc" : "ngc"}">${q.a ? "○" : "×"}</b>
            ${h ? `<span class="muted num">あなたの記録 ${h.c}/${h.n}回正解</span>` : ""}</div>
        </div>
        ${sec("解説", q.ex)}
        ${sec("ポイント", d.pt)}
        ${sec("ひっかけ注意", d.trap, "warn")}
        ${sec("あわせて覚える", d.rel)}
        ${d.law && d.law.length ? `<div class="dsec"><div class="dlabel">条文を読む</div>${d.law.map(lawLink).join("")}</div>` : ""}
        ${same.length > 1 ? `<button class="btn ghost" data-topic style="margin-top:20px">「${esc(q.topic)}」の${same.length}問を演習</button>` : ""}
        <button class="btn" data-close style="margin-top:10px">戻る</button>
      </div>`;
    const close = () => { ov.remove(); document.body.classList.remove("ov-open"); };
    ov.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
    const tb = ov.querySelector("[data-topic]");
    if (tb) tb.addEventListener("click", () => { close(); startQuiz({ cat: q.cat, topic: q.topic, mode: "random", count: 0 }); });
    document.body.appendChild(ov);
    document.body.classList.add("ov-open");
    // スマホの「戻る」操作でも閉じられるようにする
    history.pushState({ ov: 1 }, "");
    const onPop = () => { close(); window.removeEventListener("popstate", onPop); };
    window.addEventListener("popstate", onPop);
    ov.querySelectorAll("[data-close], [data-topic]").forEach(b => b.addEventListener("click", () => {
      window.removeEventListener("popstate", onPop);
      if (history.state && history.state.ov) history.back();
    }));
  }

  // ───── 弱点分析 ─────
  function renderStats() {
    const all = statsFor(() => true);
    const topics = topicStats().filter(t => t.n > 0).map(t => ({ ...t, rate: t.c / t.n }));
    const weak = topics.slice().sort((a, b) => a.rate - b.rate || b.n - a.n).filter(t => t.rate < 0.8).slice(0, 8);
    const recent = store.sessions.slice(-7);

    app.innerHTML = `
      <h1>弱点分析</h1>
      <p class="lead">回答 ${all.n}回 ・ 正答率 ${pct(all.rate)} ・ 要復習 ${all.wrongNow}問</p>

      <h2>分野別の正答率</h2>
      <div class="cats">
        ${CATS.map(c => {
          const s = statsFor(q => q.cat === c.id);
          return `<div class="card cat">
            <div class="row between"><span class="name">${c.name}</span><span class="muted">本試験${c.exam}問</span></div>
            <div class="bar"><i style="width:${s.rate == null ? 0 : s.rate * 100}%;background:${c.color}"></i></div>
            <div class="row between"><span class="num" style="font-weight:700">${pct(s.rate)}</span><span class="muted num">${s.seen}/${s.total}問</span></div>
          </div>`;
        }).join("")}
      </div>

      <h2>苦手な論点（正答率80%未満）</h2>
      <div class="card" style="padding:4px 14px">
        ${weak.length ? `<ul class="list weak">
          ${weak.map(t => `<li>
            <span class="t"><span class="tag" style="background:${catOf[t.cat].color};font-size:11px">${catOf[t.cat].name}</span><br>${esc(t.topic)}</span>
            <span class="rate num">${pct(t.rate)}</span>
            <button class="mini" data-cat="${t.cat}" data-topic="${esc(t.topic)}">演習</button>
          </li>`).join("")}
        </ul>` : `<div class="empty">${topics.length ? "正答率80%未満の論点はありません" : "問題を解くと、ここに苦手な論点が表示されます"}</div>`}
      </div>

      <h2>直近の演習</h2>
      <div class="card" style="padding:4px 14px">
        ${recent.length ? `<ul class="list">
          ${recent.reverse().map(s => {
            const d = new Date(s.t);
            return `<li><span class="t muted num" style="flex:1">${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}${s.f && s.f !== "ox" ? "　" + FMT[s.f] : ""}</span><span class="num">${s.c} / ${s.n}</span><span class="num" style="width:48px;text-align:right;font-weight:700">${pct(s.c / s.n)}</span></li>`;
          }).join("")}
        </ul>` : `<div class="empty">まだ演習の記録がありません</div>`}
      </div>
    `;
    app.querySelectorAll(".mini").forEach(b => b.addEventListener("click", () => {
      startQuiz({ cat: b.dataset.cat, topic: b.dataset.topic, mode: "random", count: 0 });
    }));
  }

  // ───── 設定 ─────
  function renderSettings() {
    app.innerHTML = `
      <h1>設定</h1>
      <h2>記録のバックアップ</h2>
      <div class="card">
        <div class="muted" style="margin-bottom:12px">記録はこの端末のブラウザ内に保存されています。機種変更やブラウザのデータ削除の前に書き出してください。</div>
        <button class="btn ghost" id="exp">記録を書き出す</button>
        <button class="btn ghost" id="impBtn">記録を読み込む</button>
        <input type="file" id="imp" accept="application/json" hidden>
        <div id="msg" class="muted" style="margin-top:10px"></div>
      </div>

      <h2>記録の消去</h2>
      <div class="card">
        <button class="btn danger" id="reset">すべての記録を消す</button>
      </div>

      <p class="muted" style="margin-top:24px">収録 ${QS.length}問（${CATS.map(c => `${c.name}${QS.filter(q => q.cat === c.id).length}`).join("・")}）<br>
      問題と解説はオリジナルです。法改正により内容が変わることがあるため、最新の法令・テキストもあわせて確認してください。</p>
    `;
    document.getElementById("exp").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(store, null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      const d = new Date();
      a.href = URL.createObjectURL(blob);
      a.download = `takken_record_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const imp = document.getElementById("imp");
    document.getElementById("impBtn").addEventListener("click", () => imp.click());
    imp.addEventListener("change", async () => {
      const f = imp.files[0];
      if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (!d.hist) throw new Error("形式が違います");
        store = { v: 1, hist: d.hist, sessions: d.sessions || [], examDate: d.examDate || store.examDate };
        save();
        renderSettings();
        document.getElementById("msg").textContent = "読み込みました。";
      } catch (e) {
        document.getElementById("msg").textContent = "読み込めませんでした（" + e.message + "）";
      }
    });
    const reset = document.getElementById("reset");
    reset.addEventListener("click", () => {
      // 誤操作防止のため2回押しで消去
      if (reset.dataset.armed) {
        store = { v: 1, hist: {}, sessions: [], examDate: store.examDate };
        save();
        renderSettings();
        document.getElementById("msg").textContent = "記録を消しました。";
      } else {
        reset.dataset.armed = "1";
        reset.textContent = "もう一度押すと消去します";
        setTimeout(() => { if (reset.isConnected) { delete reset.dataset.armed; reset.textContent = "すべての記録を消す"; } }, 4000);
      }
    });
  }

  render();

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
