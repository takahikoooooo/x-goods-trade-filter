const STORAGE_KEY = "xGoodsTradeSearchConditions";

const state = {
  workTitle: "",
  targetName: "",
  itemType: "",
  excludeWords: "",
  intent: "offer",
  posts: "",
  saved: []
};

const elements = {
  form: document.querySelector("#search-form"),
  workTitle: document.querySelector("#work-title"),
  targetName: document.querySelector("#target-name"),
  itemType: document.querySelector("#item-type"),
  excludeWords: document.querySelector("#exclude-words"),
  queryOutput: document.querySelector("#query-output"),
  openX: document.querySelector("#open-x"),
  copyQuery: document.querySelector("#copy-query"),
  saveCondition: document.querySelector("#save-condition"),
  postInput: document.querySelector("#post-input"),
  results: document.querySelector("#results"),
  matchCount: document.querySelector("#match-count"),
  reverseCount: document.querySelector("#reverse-count"),
  unknownCount: document.querySelector("#unknown-count"),
  clearPosts: document.querySelector("#clear-posts"),
  savedList: document.querySelector("#saved-list"),
  clearSaved: document.querySelector("#clear-saved")
};

const offerMarkers = ["譲", "讓", "お譲り", "譲ります", "提供", "出"];
const wantMarkers = ["求", "求む", "求め", "希望", "探して", "買取"];
const hardStopMarkers = ["交換", "郵送", "手渡し", "都内", "大阪", "名古屋", "条件", "固定", "bio", "プロカ", "ツイフィ", "リトリン"];

function normalizeText(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[：]/g, ":")
    .replace(/[，、／/|｜]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitTerms(value) {
  return normalizeText(value)
    .split(/[,\s]+/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function currentIntentLabel() {
  return state.intent === "offer" ? "譲" : "求";
}

function generateQuery() {
  const parts = [];
  if (state.workTitle) parts.push(`"${state.workTitle}"`);
  if (state.targetName) parts.push(`"${state.targetName}"`);
  if (state.itemType) parts.push(state.itemType);

  const positive = state.intent === "offer"
    ? "(譲 OR 讓 OR お譲り OR 交換)"
    : "(求 OR 求む OR 求め OR 希望 OR 交換)";
  parts.push(positive);

  splitTerms(state.excludeWords).forEach((term) => {
    parts.push(`-${term}`);
  });

  return parts.join(" ").trim();
}

function updateQuery() {
  const query = generateQuery();
  elements.queryOutput.textContent = query || "探したいキャラ・グッズを入力してください";
  elements.openX.href = query
    ? `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`
    : "https://x.com/search";
}

function splitPosts(rawText) {
  return rawText
    .split(/\n\s*\n|---+|https?:\/\/x\.com\/\S+/i)
    .map((post) => post.trim())
    .filter(Boolean);
}

function findMarkerPositions(text, markers, type) {
  const positions = [];
  markers.forEach((marker) => {
    const regex = new RegExp(escapeRegExp(normalizeText(marker)), "g");
    let match = regex.exec(text);
    while (match) {
      positions.push({ index: match.index, marker, type });
      match = regex.exec(text);
    }
  });
  return positions;
}

function buildSections(post) {
  const normalized = normalizeText(post);
  const markerPositions = [
    ...findMarkerPositions(normalized, offerMarkers, "offer"),
    ...findMarkerPositions(normalized, wantMarkers, "want")
  ].sort((a, b) => a.index - b.index);

  return markerPositions.map((position, index) => {
    const nextMarker = markerPositions[index + 1];
    const naturalEnd = nextMarker ? nextMarker.index : normalized.length;
    const hardStop = hardStopMarkers
      .map((marker) => normalized.indexOf(normalizeText(marker), position.index + position.marker.length))
      .filter((markerIndex) => markerIndex > -1 && markerIndex < naturalEnd)
      .sort((a, b) => a - b)[0];
    const end = hardStop ?? naturalEnd;
    return {
      type: position.type,
      marker: position.marker,
      text: normalized.slice(position.index, end)
    };
  });
}

function targetMatchesSection(sectionText, terms) {
  if (!terms.length) return false;
  return terms.every((term) => sectionText.includes(term));
}

function classifyPost(post) {
  const targetTerms = splitTerms(state.targetName);
  const itemTerms = splitTerms(state.itemType);
  const searchTerms = [...targetTerms, ...itemTerms];
  const sections = buildSections(post);
  const offerHit = sections.some((section) => section.type === "offer" && targetMatchesSection(section.text, targetTerms));
  const wantHit = sections.some((section) => section.type === "want" && targetMatchesSection(section.text, targetTerms));
  const wholeText = normalizeText(post);
  const wholeTextHit = searchTerms.length > 0 && searchTerms.every((term) => wholeText.includes(term));

  if (state.intent === "offer" && offerHit) return { status: "match", reason: "譲側に対象語があります" };
  if (state.intent === "offer" && wantHit) return { status: "reverse", reason: "求側に対象語があります" };
  if (state.intent === "want" && wantHit) return { status: "match", reason: "求側に対象語があります" };
  if (state.intent === "want" && offerHit) return { status: "reverse", reason: "譲側に対象語があります" };
  if (wholeTextHit) return { status: "unknown", reason: "対象語はありますが、譲求の区画が不明です" };
  return { status: "unknown", reason: "対象語または区画を確認できません" };
}

function statusLabel(status) {
  if (status === "match") return `${currentIntentLabel()}側に該当`;
  if (status === "reverse") return "逆条件";
  return "判定不明";
}

function highlightTarget(text) {
  const terms = splitTerms(state.targetName);
  if (!terms.length) return text;
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  return text.replace(pattern, '<span class="matched-word">$1</span>');
}

function renderResults() {
  const posts = splitPosts(state.posts);
  const classified = posts.map((post) => ({ post, ...classifyPost(post) }));
  const counts = classified.reduce(
    (acc, item) => {
      acc[item.status] += 1;
      return acc;
    },
    { match: 0, reverse: 0, unknown: 0 }
  );

  elements.matchCount.textContent = counts.match;
  elements.reverseCount.textContent = counts.reverse;
  elements.unknownCount.textContent = counts.unknown;

  if (!classified.length) {
    elements.results.innerHTML = '<div class="empty-state">投稿文を貼り付けると、譲側・求側・判定不明に分類します。</div>';
    return;
  }

  const ordered = classified.sort((a, b) => {
    const rank = { match: 0, reverse: 1, unknown: 2 };
    return rank[a.status] - rank[b.status];
  });

  elements.results.innerHTML = ordered
    .map((item) => `
      <article class="result-card">
        <header>
          <strong>${item.reason}</strong>
          <span class="tag ${item.status}">${statusLabel(item.status)}</span>
        </header>
        <p>${highlightTarget(escapeHtml(item.post)).replace(/\n/g, "<br>")}</p>
      </article>
    `)
    .join("");
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function readStateFromInputs() {
  state.workTitle = elements.workTitle.value.trim();
  state.targetName = elements.targetName.value.trim();
  state.itemType = elements.itemType.value.trim();
  state.excludeWords = elements.excludeWords.value.trim();
  state.intent = new FormData(elements.form).get("intent") || "offer";
}

function renderSaved() {
  if (!state.saved.length) {
    elements.savedList.innerHTML = '<div class="empty-state">よく使う検索条件を保存できます。</div>';
    return;
  }

  elements.savedList.innerHTML = state.saved
    .map((item, index) => `
      <article class="saved-card">
        <header>
          <strong>${escapeHtml(item.targetName || "無題")}</strong>
          <span class="tag match">${item.intent === "offer" ? "譲" : "求"}</span>
        </header>
        <p>${escapeHtml(item.workTitle || "作品名なし")} / ${escapeHtml(item.itemType || "種別なし")}</p>
        <div class="action-row">
          <button type="button" data-load="${index}">読み込み</button>
          <a href="${item.url}" target="_blank" rel="noopener">Xで開く</a>
        </div>
      </article>
    `)
    .join("");
}

function saveToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.saved));
}

function loadSaved() {
  try {
    state.saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    state.saved = [];
  }
}

function fillInputs(item) {
  elements.workTitle.value = item.workTitle || "";
  elements.targetName.value = item.targetName || "";
  elements.itemType.value = item.itemType || "";
  elements.excludeWords.value = item.excludeWords || "";
  const radio = document.querySelector(`input[name="intent"][value="${item.intent || "offer"}"]`);
  if (radio) radio.checked = true;
  readStateFromInputs();
  updateQuery();
  renderResults();
}

elements.form.addEventListener("input", () => {
  readStateFromInputs();
  updateQuery();
  renderResults();
});

elements.form.addEventListener("change", () => {
  readStateFromInputs();
  updateQuery();
  renderResults();
});

elements.postInput.addEventListener("input", () => {
  state.posts = elements.postInput.value;
  renderResults();
});

elements.copyQuery.addEventListener("click", async () => {
  const query = generateQuery();
  if (!query) return;
  await navigator.clipboard.writeText(query);
  elements.copyQuery.textContent = "コピー済み";
  setTimeout(() => {
    elements.copyQuery.textContent = "コピー";
  }, 1200);
});

elements.saveCondition.addEventListener("click", () => {
  readStateFromInputs();
  if (!state.targetName) {
    elements.targetName.focus();
    return;
  }
  const query = generateQuery();
  state.saved.unshift({
    workTitle: state.workTitle,
    targetName: state.targetName,
    itemType: state.itemType,
    excludeWords: state.excludeWords,
    intent: state.intent,
    query,
    url: `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`,
    savedAt: new Date().toISOString()
  });
  state.saved = state.saved.slice(0, 10);
  saveToStorage();
  renderSaved();
});

elements.savedList.addEventListener("click", (event) => {
  const loadButton = event.target.closest("[data-load]");
  if (!loadButton) return;
  const item = state.saved[Number(loadButton.dataset.load)];
  if (item) fillInputs(item);
});

elements.clearPosts.addEventListener("click", () => {
  elements.postInput.value = "";
  state.posts = "";
  renderResults();
});

elements.clearSaved.addEventListener("click", () => {
  state.saved = [];
  saveToStorage();
  renderSaved();
});

loadSaved();
readStateFromInputs();
updateQuery();
renderResults();
renderSaved();
