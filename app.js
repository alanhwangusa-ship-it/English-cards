const db = new Dexie('VocabAppDB');
db.version(1).stores({ vocabulary: '&word, next_review_date' });

// 设置状态
let settings = {
    mode: localStorage.getItem('studyMode') || 'decode',
    showChinese: localStorage.getItem('showChinese') !== 'false'
};

const els = {
    // 基础 UI
    upload: document.getElementById('csv-upload'),
    progressText: document.getElementById('progress-text'),
    progressBar: document.getElementById('progress-bar-fill'),
    flashcard: document.getElementById('flashcard'),
    cardInner: document.getElementById('card-inner'),
    emptyState: document.getElementById('empty-state'),
    
    // 设置
    settingsToggle: document.getElementById('settings-toggle'),
    settingsPanel: document.getElementById('settings-panel'),
    settingsClose: document.getElementById('settings-close'),
    chineseToggle: document.getElementById('show-chinese-toggle'),
    
    // 内容
    wordText: document.getElementById('word-text'),
    clozeSentence: document.getElementById('cloze-sentence'),
    spellingHint: document.getElementById('spelling-hint'),
    spellInput: document.getElementById('spell-input'),
    spellFeedback: document.getElementById('spell-feedback'),
    frontCnHint: document.getElementById('front-cn-hint'),
    
    // 背面
    backWordText: document.getElementById('back-word-text'),
    translation: document.getElementById('word-translation'),
    exampleEn: document.getElementById('word-example-en'),
    exampleCn: document.getElementById('word-example-cn'),
    
    // 控制
    btnShow: document.getElementById('btn-show-answer'),
    scoreButtons: document.getElementById('score-buttons')
};

let currentQueue = [];
let totalToday = 0;
let currentWord = null;

async function init() {
    await loadQueue();
    applySettingsUI();
    
    els.upload.addEventListener('change', handleFileUpload);
    els.btnShow.addEventListener('click', handleMainAction);
    els.settingsToggle.addEventListener('click', () => els.settingsPanel.classList.toggle('hidden'));
    els.settingsClose.addEventListener('click', saveSettings);
    
    // 监听回车直接提交拼写
    els.spellInput.addEventListener('keypress', (e) => { if(e.key === 'Enter') handleMainAction(); });

    document.getElementById('tts-word-btn').addEventListener('click', (e) => { e.stopPropagation(); speak(currentWord.word); });
    document.getElementById('tts-sentence-btn').addEventListener('click', (e) => { e.stopPropagation(); speak(currentWord.example_en, true); });
    
    document.querySelectorAll('.score-btn').forEach(btn => {
        btn.addEventListener('click', (e) => processScore(parseInt(e.target.dataset.score)));
    });
}

// 应用设置到 UI 勾选状态
function applySettingsUI() {
    document.querySelector(`input[name="mode"][value="${settings.mode}"]`).checked = true;
    els.chineseToggle.checked = settings.showChinese;
}

// 保存设置
function saveSettings() {
    settings.mode = document.querySelector('input[name="mode"]:checked').value;
    settings.showChinese = els.chineseToggle.checked;
    localStorage.setItem('studyMode', settings.mode);
    localStorage.setItem('showChinese', settings.showChinese);
    els.settingsPanel.classList.add('hidden');
    renderNextWord(); // 立即重新渲染当前词
}

async function loadQueue() {
    const today = new Date().toISOString().split('T')[0];
    currentQueue = await db.vocabulary.where('next_review_date').belowOrEqual(today).limit(30).toArray();
    totalToday = currentQueue.length;
    renderNextWord();
}

function renderNextWord() {
    els.flashcard.classList.remove('flipped');
    els.spellInput.value = "";
    els.spellFeedback.innerText = "";
    
    setTimeout(() => {
        if (currentQueue.length === 0) {
            els.flashcard.classList.add('hidden');
            els.controls.classList.add('hidden');
            els.emptyState.classList.remove('hidden');
            return;
        }

        currentWord = currentQueue[0];
        
        // 1. 处理中文显隐
        document.querySelectorAll('.chinese-element').forEach(el => {
            settings.showChinese ? el.classList.remove('hidden-by-user') : el.classList.add('hidden-by-user');
        });

        // 2. 根据模式渲染正面内容
        els.wordText.classList.add('hidden');
        els.clozeSentence.classList.add('hidden');
        els.spellingHint.classList.add('hidden');
        els.spellInput.classList.add('hidden');
        els.frontCnHint.innerText = settings.showChinese ? currentWord.translation : "点击播放";

        if (settings.mode === 'decode') {
            els.wordText.classList.remove('hidden');
            els.wordText.innerText = currentWord.word;
        } else {
            els.spellInput.classList.remove('hidden');
            if (settings.mode === 'dictation') {
                els.wordText.innerText = "???";
                els.wordText.classList.remove('hidden');
            } else if (settings.mode === 'cloze') {
                els.clozeSentence.classList.remove('hidden');
                // 挖空处理：用 ____ 替换例句中的单词
                const regex = new RegExp(currentWord.word, 'gi');
                els.clozeSentence.innerText = currentWord.example_en.replace(regex, " ____ ");
            } else if (settings.mode === 'hint') {
                els.spellingHint.classList.remove('hidden');
                const w = currentWord.word;
                els.spellingHint.innerText = w[0] + "_".repeat(w.length-2) + w[w.length-1];
            }
            els.spellInput.focus();
        }

        // 填充背面
        els.backWordText.innerText = `${currentWord.word} ${currentWord.phonetic}`;
        els.translation.innerText = currentWord.translation;
        els.exampleEn.innerText = currentWord.example_en;
        els.exampleCn.innerText = currentWord.example_cn;

        els.flashcard.classList.remove('hidden');
        els.controls.classList.remove('hidden');
        els.btnShow.classList.remove('hidden');
        els.scoreButtons.classList.add('hidden');
        
        // 自动发音 (如果是听写模式，只发音不看词)
        speak(currentWord.word);
    }, 150);
}

// 处理“显示答案”或“提交拼写”
function handleMainAction() {
    if (settings.mode !== 'decode') {
        const userTyped = els.spellInput.value.trim().toLowerCase();
        const correctWord = currentWord.word.toLowerCase();
        
        if (userTyped === correctWord) {
            els.spellFeedback.innerText = "✅ 正确！";
            els.spellFeedback.className = "spell-feedback feedback-correct";
        } else {
            els.spellFeedback.innerText = `❌ 错误 (应为: ${correctWord})`;
            els.spellFeedback.className = "spell-feedback feedback-wrong";
        }
    }
    // 无论对错，翻转卡片显示详细解释
    els.flashcard.classList.add('flipped');
    els.btnShow.classList.add('hidden');
    els.scoreButtons.classList.remove('hidden');
}

// ... 其余 processScore, speak, handleFileUpload 保持不变 ...

async function processScore(quality) {
    let { repetition, interval, ease_factor, word } = currentWord;
    if (quality === 0) { repetition = 0; interval = 1; } 
    else {
        if (repetition === 0) interval = 1;
        else if (repetition === 1) interval = 6;
        else interval = Math.round(interval * ease_factor);
        repetition += 1;
        ease_factor = ease_factor + (0.1 - (3 - quality) * (0.08 + (3 - quality) * 0.02));
        if (ease_factor < 1.3) ease_factor = 1.3;
    }
    const nextDate = new Date(); nextDate.setDate(nextDate.getDate() + interval);
    await db.vocabulary.update(word, { repetition, interval, ease_factor, next_review_date: nextDate.toISOString().split('T')[0] });
    currentQueue.shift();
    renderNextWord();
}

function speak(text, isSentence = false) {
    if (!text) return;
    if (isSentence && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US'; u.rate = 0.85; window.speechSynthesis.speak(u);
    } else {
        new Audio(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2`).play();
    }
}

init();
