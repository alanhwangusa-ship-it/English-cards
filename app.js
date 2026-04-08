const db = new Dexie('VocabAppDB');
db.version(1).stores({ vocabulary: '&word, next_review_date' });

let settings = {
    mode: localStorage.getItem('studyMode') || 'decode',
    showChinese: localStorage.getItem('showChinese') !== 'false'
};

const els = {
    upload: document.getElementById('csv-upload'),
    progressText: document.getElementById('progress-text'),
    progressBar: document.getElementById('progress-bar-fill'),
    flashcard: document.getElementById('flashcard'),
    emptyState: document.getElementById('empty-state'),
    settingsToggle: document.getElementById('settings-toggle'),
    settingsPanel: document.getElementById('settings-panel'),
    settingsClose: document.getElementById('settings-close'),
    chineseToggle: document.getElementById('show-chinese-toggle'),
    exportBtn: document.getElementById('export-btn'),
    wordText: document.getElementById('word-text'),
    clozeSentence: document.getElementById('cloze-sentence'),
    spellingHint: document.getElementById('spelling-hint'),
    spellInput: document.getElementById('spell-input'),
    spellFeedback: document.getElementById('spell-feedback'),
    frontCnHint: document.getElementById('front-cn-hint'),
    backWordText: document.getElementById('back-word-text'),
    translation: document.getElementById('word-translation'),
    exampleEn: document.getElementById('word-example-en'),
    exampleCn: document.getElementById('word-example-cn'),
    btnShow: document.getElementById('btn-show-answer')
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
    els.exportBtn.addEventListener('click', exportToCSV);
    
    els.spellInput.addEventListener('keypress', (e) => { if(e.key === 'Enter') handleMainAction(); });

    document.getElementById('tts-word-btn').addEventListener('click', (e) => { e.stopPropagation(); if(currentWord) speak(currentWord.word); });
    document.getElementById('tts-sentence-btn').addEventListener('click', (e) => { e.stopPropagation(); if(currentWord) speak(currentWord.example_en, true); });
    
    document.querySelectorAll('.score-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            processScore(parseInt(e.target.dataset.score));
        });
    });

    document.querySelector('.card-front').addEventListener('click', (e) => {
        if(e.target.closest('button') || e.target.closest('input')) return;
        if(settings.mode === 'decode' && !els.flashcard.classList.contains('flipped')) {
            handleMainAction();
        }
    });
}

function applySettingsUI() {
    const radioBtn = document.querySelector(`input[name="mode"][value="${settings.mode}"]`);
    if(radioBtn) radioBtn.checked = true;
    els.chineseToggle.checked = settings.showChinese;
}

function saveSettings() {
    settings.mode = document.querySelector('input[name="mode"]:checked').value;
    settings.showChinese = els.chineseToggle.checked;
    localStorage.setItem('studyMode', settings.mode);
    localStorage.setItem('showChinese', settings.showChinese);
    els.settingsPanel.classList.add('hidden');
    renderNextWord(); 
}

async function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    Papa.parse(file, {
        complete: async function(results) {
            const rows = results.data;
            const today = new Date().toISOString().split('T')[0];
            let importCount = 0;
            
            await db.transaction('rw', db.vocabulary, async () => {
                for (let row of rows) {
                    if (!row || row.length < 1 || !row[0].trim()) continue;
                    
                    const wordData = {
                        word: row[0] ? row[0].trim() : '',
                        phonetic: row[1] ? row[1].trim() : '',
                        translation: row[2] ? row[2].trim() : '',
                        example_en: row[3] ? row[3].trim() : '',
                        example_cn: row[4] ? row[4].trim() : ''
                    };

                    const existing = await db.vocabulary.get(wordData.word);
                    if (existing) {
                        await db.vocabulary.update(wordData.word, wordData);
                    } else {
                        await db.vocabulary.add({ ...wordData, repetition: 0, interval: 0, ease_factor: 2.5, next_review_date: today });
                    }
                    importCount++;
                }
            });
            alert(`成功处理了 ${importCount} 个单词！`);
            els.settingsPanel.classList.add('hidden');
            await loadQueue();
        }
    });
    event.target.value = ''; 
}

async function exportToCSV() {
    const allWords = await db.vocabulary.toArray();
    if(allWords.length === 0) { alert("词库是空的！"); return; }
    const csvData = allWords.map(w => [w.word, w.phonetic, w.translation, w.example_en, w.example_cn]);
    const csv = Papa.unparse(csvData);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Anki_Backup_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
}

async function loadQueue() {
    const today = new Date().toISOString().split('T')[0];
    currentQueue = await db.vocabulary.where('next_review_date').belowOrEqual(today).limit(30).toArray();
    totalToday = currentQueue.length;
    renderNextWord();
}

function updateProgress() {
    const remaining = currentQueue.length;
    const completed = totalToday - remaining;
    els.progressText.innerText = `CARD ${completed + 1} OF ${totalToday}`;
    const percent = totalToday === 0 ? 0 : ((completed) / totalToday) * 100;
    els.progressBar.style.width = `${percent}%`;
}

function renderNextWord() {
    els.flashcard.classList.remove('flipped');
    els.spellInput.value = "";
    els.spellFeedback.innerText = "";
    
    setTimeout(() => {
        if (currentQueue.length === 0) {
            els.flashcard.classList.add('hidden');
            els.emptyState.classList.remove('hidden');
            els.progressText.innerText = "ALL DONE";
            els.progressBar.style.width = "100%";
            return;
        }

        currentWord = currentQueue[0];
        updateProgress();
        
        document.querySelectorAll('.chinese-element').forEach(el => {
            settings.showChinese ? el.classList.remove('hidden-by-user') : el.classList.add('hidden-by-user');
        });

        els.wordText.classList.add('hidden');
        els.clozeSentence.classList.add('hidden');
        els.spellingHint.classList.add('hidden');
        els.spellInput.classList.add('hidden');
        els.frontCnHint.innerText = settings.showChinese ? currentWord.translation : "点击发音";

        const safeWord = currentWord.word || "";
        const safeEn = currentWord.example_en || "No example sentence.";

        // --- Edge TTS 专用剧本生成器 ---
        // 1. 去除 "1." 和 "2."，用句号替换以产生自然停顿
        let cleanEnForTTS = safeEn.replace(/1\.\s*/g, '').replace(/2\.\s*/g, ' . ');
        // 2. 单词3遍，例句3遍
        let wordThreeTimes = `${safeWord}. ${safeWord}. ${safeWord}.`;
        let sentenceThreeTimes = `${cleanEnForTTS} . ${cleanEnForTTS} . ${cleanEnForTTS}.`;
        let ttsScript = `${wordThreeTimes} . . ${sentenceThreeTimes}`;
        // 3. 填入隐形提词器
        document.getElementById('tts-reader-text').innerText = ttsScript;
        // -----------------------------

        if (settings.mode === 'decode') {
            els.wordText.classList.remove('hidden');
            els.wordText.innerText = safeWord;
        } else {
            els.spellInput.classList.remove('hidden');
            if (settings.mode === 'dictation') {
                els.wordText.innerText = "???";
                els.wordText.classList.remove('hidden');
            } else if (settings.mode === 'cloze') {
                els.clozeSentence.classList.remove('hidden');
                const regex = new RegExp(safeWord, 'gi');
                els.clozeSentence.innerHTML = safeEn.replace(regex, " <strong style='color:var(--primary);'>____</strong> ");
            } else if (settings.mode === 'hint') {
                els.spellingHint.classList.remove('hidden');
                els.spellingHint.innerText = safeWord[0] + "_".repeat(Math.max(0, safeWord.length-2)) + (safeWord.length > 1 ? safeWord[safeWord.length-1] : "");
            }
            setTimeout(() => els.spellInput.focus(), 100); 
        }

        els.backWordText.innerText = `${safeWord} ${currentWord.phonetic || ''}`;
        els.translation.innerText = currentWord.translation || '';
        els.exampleEn.innerText = safeEn;
        els.exampleCn.innerText = currentWord.example_cn || '';

        els.emptyState.classList.add('hidden');
        els.flashcard.classList.remove('hidden');
        
        speak(safeWord);
    }, 150);
}

function handleMainAction() {
    if (settings.mode !== 'decode') {
        const userTyped = els.spellInput.value.trim().toLowerCase();
        const correctWord = (currentWord.word || "").toLowerCase();
        
        if (userTyped === correctWord) {
            els.spellFeedback.innerText = "✅ 正确！";
            els.spellFeedback.className = "spell-feedback feedback-correct";
        } else {
            els.spellFeedback.innerText = `❌ 错误 (应为: ${correctWord})`;
            els.spellFeedback.className = "spell-feedback feedback-wrong";
        }
    }
    els.flashcard.classList.add('flipped');
}

async function processScore(quality) {
    let { repetition, interval, ease_factor, word } = currentWord;
    
    if (quality === 0) { 
        repetition = 0; interval = 1; 
    } else {
        if (repetition === 0) interval = 1;
        else if (repetition === 1) interval = 6;
        else interval = Math.round(interval * ease_factor);
        
        repetition += 1;
        ease_factor = Math.max(1.3, ease_factor + (0.1 - (3 - quality) * (0.08 + (3 - quality) * 0.02)));
    }
    
    const nextDate = new Date(); 
    nextDate.setDate(nextDate.getDate() + interval);
    
    await db.vocabulary.update(word, { 
        repetition, interval, ease_factor, 
        next_review_date: nextDate.toISOString().split('T')[0] 
    });
    
    currentQueue.shift();
    renderNextWord();
}

function speak(text, isSentence = false) {
    if (!text) return;
    if (isSentence && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel(); 
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US'; 
        u.rate = 0.85; 
        window.speechSynthesis.speak(u);
    } else {
        new Audio(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2`).play();
    }
}

init();
