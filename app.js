const db = new Dexie('VocabAppDB');
db.version(1).stores({
    vocabulary: '&word, next_review_date' 
});

const els = {
    upload: document.getElementById('csv-upload'),
    progressText: document.getElementById('progress-text'),
    progressBar: document.getElementById('progress-bar-fill'),
    flashcard: document.getElementById('flashcard'),
    cardInner: document.getElementById('card-inner'),
    emptyState: document.getElementById('empty-state'),
    
    // Front Elements
    wordText: document.getElementById('word-text'),
    phonetic: document.getElementById('word-phonetic'),
    ttsWordBtn: document.getElementById('tts-word-btn'),
    
    // Back Elements
    backWordText: document.getElementById('back-word-text'),
    translation: document.getElementById('word-translation'),
    exampleEn: document.getElementById('word-example-en'),
    exampleCn: document.getElementById('word-example-cn'),
    ttsSentenceBtn: document.getElementById('tts-sentence-btn'),
    
    // Controls
    controls: document.getElementById('controls'),
    btnShow: document.getElementById('btn-show-answer'),
    scoreButtons: document.getElementById('score-buttons')
};

let currentQueue = [];
let totalToday = 0;
let currentWord = null;

async function init() {
    await loadQueue();
    els.upload.addEventListener('change', handleFileUpload);
    
    // 点击翻阅按钮或直接点击卡片正面都可以翻转
    els.btnShow.addEventListener('click', flipCard);
    
    // 两个发音按钮
    els.ttsWordBtn.addEventListener('click', (e) => { e.stopPropagation(); speak(currentWord?.word); });
    els.ttsSentenceBtn.addEventListener('click', (e) => { e.stopPropagation(); speak(currentWord?.example_en); });
    
    document.querySelectorAll('.score-btn').forEach(btn => {
        btn.addEventListener('click', (e) => processScore(parseInt(e.target.dataset.score)));
    });
}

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
    // 确保卡片处于正面状态
    els.flashcard.classList.remove('flipped');
    
    // 稍微延迟更新内容，等待翻转动画完成，视觉更平滑
    setTimeout(() => {
        if (currentQueue.length === 0) {
            els.flashcard.classList.add('hidden');
            els.controls.classList.add('hidden');
            els.emptyState.classList.remove('hidden');
            els.progressText.innerText = "ALL DONE";
            els.progressBar.style.width = "100%";
            return;
        }

        currentWord = currentQueue[0];
        updateProgress();
        
        els.emptyState.classList.add('hidden');
        els.flashcard.classList.remove('hidden');
        els.controls.classList.remove('hidden');
        
        // 填充正面
        els.wordText.innerText = currentWord.word;
        els.phonetic.innerText = currentWord.phonetic;
        
        // 填充背面
        els.backWordText.innerText = `${currentWord.word} ${currentWord.phonetic}`;
        els.translation.innerText = currentWord.translation;
        els.exampleEn.innerText = currentWord.example_en;
        els.exampleCn.innerText = currentWord.example_cn;
        
        // 控制区状态重置
        els.btnShow.classList.remove('hidden');
        els.scoreButtons.classList.add('hidden');
        
        // 自动发音单词
        speak(currentWord.word);
    }, 150);
}

function flipCard() {
    els.flashcard.classList.add('flipped');
    els.btnShow.classList.add('hidden');
    els.scoreButtons.classList.remove('hidden');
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
        ease_factor = ease_factor + (0.1 - (3 - quality) * (0.08 + (3 - quality) * 0.02));
        if (ease_factor < 1.3) ease_factor = 1.3;
    }

    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + interval);
    const nextReviewStr = nextDate.toISOString().split('T')[0];

    await db.vocabulary.update(word, { repetition, interval, ease_factor, next_review_date: nextReviewStr });

    currentQueue.shift();
    renderNextWord();
}

// 统一使用有道词典高质量接口
function speak(text) {
    if (!text) return;
    const audio = new Audio(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2`);
    audio.play();
}

init();
