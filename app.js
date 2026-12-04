(function () {
  "use strict";

  var MAX_RESULTS = 200;
  var OUT_OF_ORDER_TERMS_LIMIT = 4;
  var STORAGE_KEY = "icd9.outOfOrder";
  var input = document.getElementById("q");
  var results = document.getElementById("results");
  var toast = document.getElementById("toast");
  var outOfOrderToggle = document.getElementById("out-of-order");
  var toastTimer = null;

  function loadOutOfOrder() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch (error) {
      return false;
    }
  }

  function saveOutOfOrder(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
    } catch (error) {
      // Storage may be unavailable (private mode, file://); ignore.
    }
  }

  function fold(value) {
    return value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\u0142/g, "l");
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("show");
    }, 1800);
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } finally {
      document.body.removeChild(area);
    }
  }

  function copyCode(code) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(code).then(
        function () { showToast("Skopiowano kod " + code); },
        function () {
          fallbackCopy(code);
          showToast("Skopiowano kod " + code);
        }
      );
    } else {
      fallbackCopy(code);
      showToast("Skopiowano kod " + code);
    }
  }

  function highlightInto(target, name, ranges) {
    if (!ranges || !window.uFuzzy) {
      target.textContent = name;
      return;
    }
    var parts = window.uFuzzy.highlight(
      name,
      ranges,
      function (part, matched) {
        var el = document.createElement(matched ? "mark" : "span");
        el.textContent = part;
        return el;
      },
      [],
      function (accum, part) {
        accum.push(part);
      }
    );
    target.append.apply(target, parts);
  }

  function buildRow(code, name, ranges) {
    var row = document.createElement("button");
    row.type = "button";
    row.className = "result";
    row.setAttribute("aria-label", "Kopiuj kod " + code + ": " + name);

    var codeEl = document.createElement("span");
    codeEl.className = "code";
    codeEl.textContent = code;

    var nameEl = document.createElement("span");
    nameEl.className = "name";
    highlightInto(nameEl, name, ranges);

    var hint = document.createElement("span");
    hint.className = "copy-hint";
    hint.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<rect x="9" y="9" width="11" height="11" rx="2.5" stroke="currentColor" stroke-width="2"/>' +
      '<path d="M5 15V6a2 2 0 0 1 2-2h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      "</svg>Kopiuj";

    row.append(codeEl, nameEl, hint);
    row.addEventListener("click", function () {
      copyCode(code);
      row.classList.add("copied");
      window.setTimeout(function () {
        row.classList.remove("copied");
      }, 900);
    });
    return row;
  }

  var idleExamples = [
    "cement",
    "proteza",
    "endoskopowa",
    "staw biodrowy",
  ];

  function renderIdle() {
    results.replaceChildren();
    var empty = document.createElement("div");
    empty.className = "empty";

    var icon = document.createElement("div");
    icon.className = "empty-icon";
    icon.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/>' +
      '<path d="m20 20-3.2-3.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      "</svg>";

    var title = document.createElement("p");
    title.className = "empty-title";
    title.textContent = "Zacznij pisać, aby znaleźć procedurę";

    var subtitle = document.createElement("p");
    subtitle.className = "empty-subtitle";
    subtitle.textContent = "Szukaj po fragmencie nazwy — wielkość liter i polskie znaki nie mają znaczenia.";

    var chips = document.createElement("div");
    chips.className = "examples";
    idleExamples.forEach(function (example) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "example";
      chip.textContent = example;
      chip.addEventListener("click", function () {
        input.value = example;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      });
      chips.appendChild(chip);
    });

    empty.append(icon, title, subtitle, chips);
    results.appendChild(empty);
  }

  function renderNoResults(query) {
    results.replaceChildren();
    var empty = document.createElement("div");
    empty.className = "empty";
    var title = document.createElement("p");
    title.className = "empty-title";
    title.textContent = "Brak wyników";
    var subtitle = document.createElement("p");
    subtitle.className = "empty-subtitle";
    subtitle.textContent = "Nie znaleziono procedury dla „" + query + "”.";
    empty.append(title, subtitle);
    results.appendChild(empty);
  }

  function renderError(message) {
    results.replaceChildren();
    var empty = document.createElement("div");
    empty.className = "empty";
    var title = document.createElement("p");
    title.className = "empty-title";
    title.textContent = "Brak danych";
    var subtitle = document.createElement("p");
    subtitle.className = "empty-subtitle";
    subtitle.textContent = message;
    empty.append(title, subtitle);
    results.appendChild(empty);
  }

  if (!Array.isArray(window.ICD9) || window.ICD9.length === 0) {
    renderError("Nie znaleziono pliku data.js. Uruchom: python3 fetch_and_format.py");
    return;
  }

  var codes = new Array(window.ICD9.length);
  var names = new Array(window.ICD9.length);
  var folded = new Array(window.ICD9.length);
  for (var i = 0; i < window.ICD9.length; i++) {
    codes[i] = window.ICD9[i][0];
    names[i] = window.ICD9[i][1];
    folded[i] = fold(names[i]);
  }

  var uf = new window.uFuzzy({ intraMode: 0 });
  var debounceTimer = null;
  var outOfOrder = loadOutOfOrder();
  outOfOrderToggle.checked = outOfOrder;

  function runSearch(rawQuery) {
    var query = rawQuery.trim();
    if (!query) {
      renderIdle();
      return;
    }

    var needle = fold(query);
    var result = uf.search(
      folded,
      needle,
      outOfOrder ? OUT_OF_ORDER_TERMS_LIMIT : 0,
      5000
    );
    var idxs = result[0];
    var info = result[1];
    var order = result[2];

    if (!idxs || idxs.length === 0) {
      renderNoResults(query);
      return;
    }

    var frag = document.createDocumentFragment();
    var count = info && order ? order.length : idxs.length;
    var limit = Math.min(count, MAX_RESULTS);

    for (var j = 0; j < limit; j++) {
      var hayIdx;
      var ranges = null;
      if (info && order) {
        var infoIdx = order[j];
        hayIdx = info.idx[infoIdx];
        ranges = info.ranges[infoIdx];
      } else {
        hayIdx = idxs[j];
      }
      frag.appendChild(buildRow(codes[hayIdx], names[hayIdx], ranges));
    }

    results.replaceChildren(frag);
  }

  input.addEventListener("input", function () {
    window.clearTimeout(debounceTimer);
    var value = input.value;
    debounceTimer = window.setTimeout(function () {
      runSearch(value);
    }, 45);
  });

  input.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      input.value = "";
      renderIdle();
      input.focus();
    }
  });

  outOfOrderToggle.addEventListener("change", function () {
    outOfOrder = outOfOrderToggle.checked;
    saveOutOfOrder(outOfOrder);
    runSearch(input.value);
  });

  var initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery) {
    input.value = initialQuery;
    runSearch(initialQuery);
  } else {
    renderIdle();
  }
})();
