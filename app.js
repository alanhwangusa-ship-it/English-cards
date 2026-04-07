const db = new Dexie('VocabAppDB');
db.version(1).stores({ vocabulary: '&word, next_review_date' });

// 设置状态 (带本地记忆)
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
    
    // 绑定所有的点击事件
    els.upload.addEventListener('change', handleFileUpload);
    els.btnShow.addEventListener('click', handleMainAction);
    els.settingsToggle.addEventListener('click', () => els.settingsPanel.classList.toggle('hidden'));
    els.settingsClose.addEventListener('click', saveSettings);
    
    // 监听回车键直接提交拼写
    els.spellInput.addEventListener('keypress', (e) => { 
        if(e.key === 'Enter') handleMainAction(); 
    });

    // 绑定发音按钮
    document.getElementById('tts-word-btn').addEventListener('click', (e) => { 
        e.stopPropagation(); 
        if(currentWord) speak(currentWord.word); 
    });
    document.getElementById('tts-sentence-btn').addEventListener('click', (e) => { 
        e.stopPropagation(); 
        if(currentWord) speak(currentWord.example_en, true); 
    });
    
    // 绑定四个打分按钮
    document.querySelectorAll('.score-btn').forEach(btn => {
        btn.addEventListener('click', (e) => processScore(parseInt(e.target.dataset.score)));
    });
}

// 1. 应用设置到 UI 勾选状态
function applySettingsUI() {
    const radioBtn = document.querySelector(`input[name="mode"][value="${settings.mode}"]`);
    if(radioBtn) radioBtn.checked = true;
    els.chineseToggle.checked = settings.showChinese;
}

// 2. 保存设置
function saveSettings() {
    settings.mode = document.querySelector('input[name="mode"]:checked').value;
    settings.showChinese = els.chineseToggle.checked;
    localStorage.setItem('studyMode', settings.mode);
    localStorage.setItem('showChinese', settings.showChinese);
    els.settingsPanel.classList.add('hidden');
    renderNextWord(); // 立即重新渲染当前卡片以应用新设置
}

// 3. 处理 CSV 文件导入
async function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    Papa.parse(file, {
        complete: async function(results) {
            const rows = results.data;
            const today = new Date().toISOString().split('T')[0];
            
            await db.transaction('rw', db.vocabulary, async () => {
                for (let row of rows) {
                    if (row.length < 5 || !row[0]) continue; 
                    
                    const wordData = {
                        word: row[0].trim(),
                        phonetic: row[1].trim(),
                        translation: row[2].trim(),
                        example_en: row[3].trim(),
                        example_cn: row[4].trim(),
                        img_keyword: row[5] ? row[5].trim() : ''
                    };

                    const existing = await db.vocabulary.get(wordData.word);
                    if (existing) {
                        await db.vocabulary.update(wordData.word, wordData);
                    } else {
                        await db.vocabulary.add({ ...wordData, repetition: 0, interval: 0, ease_factor: 2.5, next_review_date: today });
                    }
                }
            });
            alert('导入完成！');
            await loadQueue();
        }
    });
    event.target.value = ''; 
}

// 4. 加载今日队列
async function loadQueue() {
    const today = new Date().toISOString().split('T')[0];
    currentQueue = await db.vocabulary.where('next_review_date').belowOrEqual(today).limit(30).toArray();
    totalToday = currentQueue.length;
    renderNextWord();
}

// 更新进度条
function updateProgress() {
    const remaining = currentQueue.length;
    const completed = totalToday - remaining;
    els.progressText.innerText = `CARD ${completed + 1} OF ${totalToday}`;
    const percent = totalToday === 0 ? 0 : ((completed) / totalToday) * 100;
    els.progressBar.style.width = `${percent}%`;
}

// 5. 渲染卡片核心逻辑
function renderNextWord() {
    els.flashcard.classList.remove('flipped');
    els.spellInput.value = "";
    els.spellFeedback.innerText = "";
    
    setTimeout(() => {
        if (currentQueue.length === 0) {
            els.flashcard.classList.add('hidden');
            els.controls.classList.add('hidden');
            els.emptyState.classList.remove('hidden');
            els.progressText.innerText = "MISSION ACCOMPLISHED";
            els.progressBar.style.width = "100%";
            return;
        }

        currentWord = currentQueue[0];
        updateProgress();
        
        // --- 处理中文显隐逻辑 ---
        document.querySelectorAll('.chinese-element').forEach(el => {
            settings.showChinese ? el.classList.remove('hidden-by-user') : el.classList.add('hidden-by-user');
        });

        // --- 根据模式渲染正面内容 ---
        els.wordText.classList.add('hidden');
        els.clozeSentence.classList.add('hidden');
        els.spellingHint.classList.add('hidden');
        els.spellInput.classList.add('hidden');
        els.frontCnHint.innerText = settings.showChinese ? currentWord.translation : "点击播放";

        if (settings.mode === 'decode') {
            // 模式1：认读模式
            els.wordText.classList.remove('hidden');
            els.wordText.innerText = currentWord.word;
        } else {
            // 模式2、3、4：拼写模式
            els.spellInput.classList.remove('hidden');
            if (settings.mode === 'dictation') {
                els.wordText.innerText = "???";
                els.wordText.classList.remove('hidden');
            } else if (settings.mode === 'cloze') {
                els.clozeSentence.classList.remove('hidden');
                // 忽略大小写替换单词为下划线
                const regex = new RegExp(currentWord.word, 'gi');
                els.clozeSentence.innerHTML = currentWord.example_en.replace(regex, " <strong>____</strong> ");
            } else if (settings.mode === 'hint') {
                els.spellingHint.classList.remove('hidden');
                const w = currentWord.word;
                els.spellingHint.innerText = w[0] + "_".repeat(w.length-2) + w[w.length-1];
            }
            els.spellInput.focus(); // 自动聚焦输入框
        }

        // --- 填充背面内容 ---
        els.backWordText.innerText = `${currentWord.word} ${currentWord.phonetic}`;
        els.translation.innerText = currentWord.translation;
        els.exampleEn.innerText = currentWord.example_en;
        els.exampleCn.innerText = currentWord.example_cn;

        els.emptyState.classList.add('hidden');
        els.flashcard.classList.remove('hidden');
        els.controls.classList.remove('hidden');
        els.btnShow.classList.remove('hidden');
        els.scoreButtons.classList.add('hidden');
        
        // 自动发音
        speak(currentWord.word);
    }, 150);
}

// 6. 处理翻面 / 检查拼写
function handleMainAction() {
    if (settings.mode !== 'decode') {
        // 如果是拼写模式，检查对错
        const userTyped = els.spellInput.value.trim().toLowerCase();
        const correctWord = currentWord.word.toLowerCase();
        
        if (userTyped === correctWord) {
            els.spellFeedback.innerText = "✅ 拼写正确！";
            els.spellFeedback.className = "spell-feedback feedback-correct";
        } else {
            els.spellFeedback.innerText = `❌ 错误 (正确拼写: ${correctWord})`;
            els.spellFeedback.className = "spell-feedback feedback-wrong";
        }
    }
    
    // 翻转卡片
    els.flashcard.classList.add('flipped');
    els.btnShow.classList.add('hidden');
    els.scoreButtons.classList.remove('hidden');
    
    // 如果想要拼错强制重来，可以加判断逻辑，这里暂保留手动打分权利
}

// 7. 处理 Anki 算法打分
async function processScore(quality) {
    let { repetition, interval, ease_factor, word } = currentWord;
    
    if (quality === 0) { 
        repetition = 0; 
        interval = 1; 
    } else {
        if (repetition === 0) interval = 1;
        else if (repetition === 1) interval = 6;
        else interval = Math.round(interval * ease_factor);
        
        repetition += 1;
        ease_factor = ease_factor + (0.1 - (3 - quality) * (0.08 + (3 - quality) * 0.02));
        if (ease_factor < 1.3) ease_factor = 1.3;
    }
    
    const nextDate = new Date(); 
    nextDate.setDate(nextDate.getDate() + interval);
    const nextReviewStr = nextDate.toISOString().split('T')[0];
    
    await db.vocabulary.update(word, { repetition, interval, ease_factor, next_review_date: nextReviewStr });
    
    currentQueue.shift(); // 移除当前单词
    renderNextWord(); // 进入下一个
}

// 8. 语音双引擎
function speak(text, isSentence = false) {
    if (!text) return;

    if (isSentence) {
        if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel(); 
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = 'en-US'; 
            utterance.rate = 0.85; 
            window.speechSynthesis.speak(utterance);
        }
    } else {
        const audio = new Audio(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2`);
        audio.play();
    }
}

// 启动应用
init();
