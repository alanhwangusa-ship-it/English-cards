// 1. 初始化 Dexie 本地数据库
const db = new Dexie('VocabAppDB');
db.version(1).stores({
    vocabulary: '&word, next_review_date' 
});

// UI 元素绑定
const els = {
    upload: document.getElementById('csv-upload'),
    queueCount: document.getElementById('queue-count'),
    flashcard: document.getElementById('flashcard'),
    emptyState: document.getElementById('empty-state'),
    wordText: document.getElementById('word-text'),
    ttsBtn: document.getElementById('tts-btn'),
    cardBack: document.getElementById('card-back'),
    phonetic: document.getElementById('word-phonetic'),
    translation: document.getElementById('word-translation'),
    exampleEn: document.getElementById('word-example-en'),
    exampleCn: document.getElementById('word-example-cn'),
    controls: document.getElementById('controls'),
    btnShow: document.getElementById('btn-show-answer'),
    scoreButtons: document.getElementById('score-buttons')
};

let currentQueue = [];
let currentWord = null;

// 初始化加载
async function init() {
    await loadQueue();
    els.upload.addEventListener('change', handleFileUpload);
    els.btnShow.addEventListener('click', showAnswer);
    els.ttsBtn.addEventListener('click', () => speak(currentWord?.word));
    
    document.querySelectorAll('.btn-score').forEach(btn => {
        btn.addEventListener('click', (e) => processScore(parseInt(e.target.dataset.score)));
    });
}

// 2. CSV 解析与导入数据库
async function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    Papa.parse(file, {
        complete: async function(results) {
            const rows = results.data;
            const today = new Date().toISOString().split('T')[0];
            
            await db.transaction('rw', db.vocabulary, async () => {
                for (let row of rows) {
                    if (row.length < 5 || !row[0]) continue; // 过滤空行或残缺行
                    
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
                        // 如果已存在，仅更新内容，不覆盖算法进度
                        await db.vocabulary.update(wordData.word, wordData);
                    } else {
                        // 新词汇，初始化算法参数
                        await db.vocabulary.add({
                            ...wordData,
                            repetition: 0,
                            interval: 0,
                            ease_factor: 2.5,
                            next_review_date: today
                        });
                    }
                }
            });
            alert('导入完成！');
            await loadQueue();
        }
    });
    event.target.value = ''; // 重置 file input
}

// 3. 加载今日队列
async function loadQueue() {
    const today = new Date().toISOString().split('T')[0];
    currentQueue = await db.vocabulary
        .where('next_review_date')
        .belowOrEqual(today)
        .limit(30) // 每次学习取30个
        .toArray();
    
    els.queueCount.innerText = currentQueue.length;
    renderNextWord();
}

// 4. 渲染界面
function renderNextWord() {
    if (currentQueue.length === 0) {
        els.flashcard.classList.add('hidden');
        els.controls.classList.add('hidden');
        els.emptyState.classList.remove('hidden');
        return;
    }

    currentWord = currentQueue[0]; // 取第一个
    els.emptyState.classList.add('hidden');
    els.flashcard.classList.remove('hidden');
    els.controls.classList.remove('hidden');
    
    // 重置卡片状态到正面
    els.wordText.innerText = currentWord.word;
    els.cardBack.classList.add('hidden');
    els.btnShow.classList.remove('hidden');
    els.scoreButtons.classList.add('hidden');
    
    // 自动发音
    speak(currentWord.word);
}

function showAnswer() {
    els.phonetic.innerText = currentWord.phonetic;
    els.translation.innerText = currentWord.translation;
    els.exampleEn.innerText = currentWord.example_en;
    els.exampleCn.innerText = currentWord.example_cn;
    
    els.cardBack.classList.remove('hidden');
    els.btnShow.classList.add('hidden');
    els.scoreButtons.classList.remove('hidden');
}

// 5. 核心：SM-2 算法打分机制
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

    // 计算下次复习日期
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + interval);
    const nextReviewStr = nextDate.toISOString().split('T')[0];

    // 更新数据库
    await db.vocabulary.update(word, {
        repetition,
        interval,
        ease_factor,
        next_review_date: nextReviewStr
    });

    // 从当前队列移除并进入下一个
    currentQueue.shift();
    els.queueCount.innerText = currentQueue.length;
    renderNextWord();
}

// 6. 语音朗读 (Web Speech API)
function speak(text) {
    if (!text || !window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    // 在 Edge 浏览器中会自动调用微软自然语音
    window.speechSynthesis.speak(utterance);
}

// 启动应用
init();
