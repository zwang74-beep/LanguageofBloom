let speechRec, video, faceMesh;
let faces = [];
let flowerConfig = null;
let currentMood = 'neutral';
let flowerTemplate = "default";
let moodSharpness = 0;  // 0 = neutral, >0 = positive smooth, <0 = negative sharp
let moodBlend = 0;        // -1..1  (negative..positive) 平滑过渡
let moodBlendTarget = 0;  // 目标值

let mic, fft;
let volumeLevel = 0;
// 🆕 声波条的平滑值（必须在这里声明）
let smoothVol = 0;

// seed → controlling flower color
let colorSeed = 0;

let statusSpan;

// paper texture
let paperTexture;

let brushImg;

function preload() {
  faceMesh = ml5.faceMesh({
    maxFaces: 1,
    flipHorizontal: true
  });

  paperTexture = loadImage("papertexture.png");

  // 🌸 新增 - 透明 PNG 水彩笔刷
  brushImg = loadImage("brush.png");
}

// ─────────────────────────────────────────
// 花朵遮罩（挖出脸部区域）
// ─────────────────────────────────────────
function drawFlowerMask(cx, cy, size) {
  const petals = 8;
  const innerR = size * 0.55;
  const outerR = size * 0.95;

  beginShape();
  for (let i = 0; i < 360; i += 3) {
    const rad = radians(i);
    const wave = sin(rad * petals) * 0.35;
    const r = lerp(innerR, outerR, (wave + 1) / 2);
    vertex(cx + cos(rad) * r, cy + sin(rad) * r);
  }
  endShape(CLOSE);
}

function setup() {
  const canvas = createCanvas(windowWidth, windowHeight);
  canvas.parent('video-container');

  // Camera
  video = createCapture(VIDEO);
  video.size(width, height);
  video.hide();

  // FaceMesh 初始化（你缺失的这一行）
  faceMesh = ml5.faceMesh({ maxFaces: 1, flipHorizontal: true });
  faceMesh.detectStart(video, gotFaces);

  // 麦克风输入（用于实时音量）
mic = new p5.AudioIn();
mic.start();

// FFT 用来分析音量
fft = new p5.FFT();
fft.setInput(mic);

  // Speech recognition
speechRec = new p5.SpeechRec('en-US', gotSpeech);
  speechRec.continuous = false;
  speechRec.interimResults = false;

  statusSpan = document.getElementById('status');

  // 创建 5 根波形柱
  const volBar = document.getElementById("volume-bar");
  for (let i = 0; i < 5; i++) {
    const div = document.createElement("div");
    div.className = "volume-line";
    div.style.height = "3px";
    volBar.appendChild(div);
  }

  // 🚀 Fast Loop recognition — 只使用这个版本，不用任何旧的自动重启
  setTimeout(() => {
    startFastRecognition();
  }, 500);

  frameRate(30);
}

let isRecognizing = false;

function startFastRecognition() {
  if (isRecognizing) return;

  isRecognizing = true;

  try {
    speechRec.start(false, false);
  } catch (e) {
    console.warn("Speech already running");
    return;
  }

  speechRec.onEnd = () => {
    isRecognizing = false;
    setTimeout(() => startFastRecognition(), 120);
  };

  speechRec.onError = () => {
    if (statusSpan) statusSpan.textContent = "Didn't catch that — please try again";
    setTimeout(() => {
      if (statusSpan) statusSpan.textContent = "Listening...";
    }, 1200);

    isRecognizing = false;
    setTimeout(() => startFastRecognition(), 200);
  };
}

function updateVolumeBar(level) {
  const bars = document.getElementsByClassName("volume-line");
  const intensity = Math.max(0.05, level); // 防止太小

  for (let i = 0; i < bars.length; i++) {
    // 让不同柱子有一点随机差异（可视化更自然）
    let offset = Math.sin(Date.now()/80 + i*1.3) * 0.2 + 1;

    const h = Math.min(20, 3 + intensity * 20 * offset);
    bars[i].style.height = `${h}px`;
  }
}


function draw() {
  background(0);
moodBlend = lerp(moodBlend, moodBlendTarget, 0.22); // 0.18~0.3 都行，越大越明显

  push();
  translate(width, 0);
  scale(-1, 1);

  image(video, 0, 0, width, height);
  filter(GRAY);

  let bbox = null;

  if (faces.length > 0) {
    const box = getFaceCenterAndSize(faces[0]);
    bbox = box;

    fill(0);
    noStroke();
    rect(0, 0, width, height);

    erase();
    drawFlowerMask(box.x, box.y, box.size);
    noErase();

    if (flowerConfig) drawFlower(box.x, box.y, box.size, currentMood);

  } else {
    fill(0);
    rect(0, 0, width, height);
  }


// ---- Realtime volume detection ----
let spectrum = fft.analyze();
volumeLevel = fft.getEnergy(100, 10000);  // 抓主要频段（人声）

// 放大动态范围
let boosted = map(volumeLevel, 0, 255, 0, 1);
boosted = pow(boosted, 0.25);   // sqrt：更灵敏
let barHeight = boosted * 40;  // 最大 40px，可自行调节

// 缓动，让柱子看起来柔和
smoothVol = lerp(smoothVol, barHeight, 0.25);

// 更新柱子
let lines = document.querySelectorAll(".volume-line");
lines.forEach((line) => {
  let h = smoothVol * random(0.8, 1.6);  // 每条稍微随机
  line.style.height = `${h}px`;
});

  pop();
    // ─────────────────────────────────
  // 静态 Halftone 点状背景（不动）
  // ─────────────────────────────────
  push();
  colorMode(HSB, 360, 100, 100, 100);
  noStroke();
  randomSeed(99999);

  const step = 10;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = dist(0, 0, cx, cy);

  for (let yy = 0; yy < height; yy += step) {
    for (let xx = 0; xx < width; xx += step) {
      
      if (bbox && flowerConfig) {
        const d2 = dist(xx, yy, bbox.x, bbox.y);
        if (d2 < bbox.size * 0.6) continue;
      }

      const d = dist(xx, yy, cx, cy) / maxDist;

      fill(0, 0, lerp(0, 70, d * d), lerp(10, 80, d * d));
      ellipse(xx, yy, step * 0.4);
    }
  }
  pop();//halftone done

  // ────────────────────────────────
  // 纸纹理叠加
  // ────────────────────────────────
  if (paperTexture) {
    push();
    imageMode(CORNER);
    tint(160, 190);
    blendMode(OVERLAY);
    image(paperTexture, 0, 0, width, height);
    blendMode(BLEND);
    pop();
  }
}

// ─────────────────────────────────
// Speech
// ─────────────────────────────────

function gotSpeech() {
updateVolumeBar(speechRec.resultConfidence || 0.05);

  // -----------------------------------------------------
  // 1) 置信度过滤（麦克风灵敏度）
  // -----------------------------------------------------
  // 如果 API 给了识别置信度（0~1），我们过滤太小声/噪音
  if (speechRec.resultConfidence && speechRec.resultConfidence < 0.1) {
    if (statusSpan) statusSpan.textContent = "Too quiet — say that again";

    setTimeout(() => {
      if (statusSpan) statusSpan.textContent = "Listening...";
    }, 2000);

    return; // 不继续执行
  }


  // -----------------------------------------------------
  // 2) 没有识别到句子（空白、噪声音节、不成词）
  // -----------------------------------------------------
  if (!speechRec.resultValue) {
    if (statusSpan) statusSpan.textContent = "Didn't catch that — please try again";

    setTimeout(() => {
      if (statusSpan) statusSpan.textContent = "Listening...";
    }, 2000);

    return; // 不继续执行
  }


  // -----------------------------------------------------
  // 3) 正常识别到文本（你的原本逻辑 + 累积变化）
  // -----------------------------------------------------
  const text = speechRec.resultString;
  const mood = classifyMoodFromText(text);

  // —— 累积情绪形态变化 ——  
  if (mood === "positive term") {
    moodSharpness += 0.3;      // 花朵更圆一点
  } 
  else if (mood === "pejorative term") {
    moodSharpness -= 0.4;      // 花朵更尖一点
  }

  // 限制范围避免形变过度
  moodSharpness = constrain(moodSharpness, -5, 5);
moodBlendTarget = (mood === "positive term") ? 1 : (mood === "pejorative term" ? -1 : 0);
// 平滑过渡
  // —— 颜色持续变化（保留你的逻辑） ——  
  colorSeed = textToSeed(text);

  // 永远显示花朵
  flowerConfig = true;

  // 保存当前情绪
  currentMood = mood;

  // —— 更新状态栏 ——  
  if (statusSpan) {
    statusSpan.textContent = `Heard: "${text}" → mood: ${currentMood}`;
  }
}

function textToSeed(str) {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    s = (s * 31 + str.charCodeAt(i)) & 0x7fffffff;
  }
  return s;
}

// ─────────────────────────────────
// Face Detection
// ─────────────────────────────────
function gotFaces(results) {
  faces = results;
}

function getFaceCenterAndSize(face) {
  let minX = 1e9, maxX = -1e9;
  let minY = 1e9, maxY = -1e9;

  for (let kp of face.keypoints) {
    if (!kp) continue;
    minX = min(minX, kp.x);
    maxX = max(maxX, kp.x);
    minY = min(minY, kp.y);
    maxY = max(maxY, kp.y);
  }

  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    size: max(maxX - minX, maxY - minY) * 1.4
  };
}

// ─────────────────────────────────
// Text → Mood
// ─────────────────────────────────
function classifyMoodFromText(text) {
  if (!text || text.trim().length === 0) return "neutral";

  // lowercase + trim
  let s = text.toLowerCase().trim();

  // ─────────────────────────────────────
  // 1. 清洗标点（比如 upset. → upset）
  // ─────────────────────────────────────
  let words = s.split(/\s+/).map(w => w.replace(/[^\w]/g, ""));

  // ─────────────────────────────────────
  // 2. 词干提取（annoying / annoyed / annoys → annoy）
  // ─────────────────────────────────────
  function stem(w) {
    return w.replace(/(ing|ed|es|s)$/g, "");
  }
  let stems = words.map(w => stem(w));

  // ─────────────────────────────────────
  // 3. 强制负向短语（最高优先级）
  // ─────────────────────────────────────
  const strongNeg = [
    "i hate you",
    "hate you",
    "fuck you",
    "go away",
    "shut up",
    "you are stupid",
    "youre stupid",
  ];
  for (let phrase of strongNeg) {
    if (s.includes(phrase)) return "pejorative term";
  }

  // ─────────────────────────────────────
  // 4. 英文情绪词库（扩展 + 优化）
  //    使用词干匹配，减少语音识别带来的变体
  // ─────────────────────────────────────

  const positive = {
    "love": 3, "amaz": 3, "wonderful": 3, "fantastic": 3,
    "great": 2, "good": 2, "nice": 2, "beautiful": 2, "awesome": 2,
    "happy": 2, "joy": 2, "smile": 1, "like": 1, "sweet": 1,
    "calm": 1, "relax": 1, "peace": 1
  };

  const negative = {
    "annoy": -3, "angry": -3, "upset": -3, "sad": -2, "hurt": -2,
    "bor": -2,          // boring / bored / bore → bor
    "bad": -2, "terrible": -3, "awful": -3, "hate": -3,
    "disgust": -3, "fear": -2, "cry": -2, "sick":-2,
    "stress": -3, "tire": -1, "uncomfortable":-2, 
    "shit": -3, "fuck": -3, "stupid": -3
  };

  // ─────────────────────────────────────
  // 5. 检查每个词（stems 版本）
  // ─────────────────────────────────────
  let score = 0;

  for (let w of stems) {
    if (positive[w] !== undefined) score += positive[w];
    if (negative[w] !== undefined) score += negative[w];
  }

  // ─────────────────────────────────────
  // 6. 修正语音识别最常见错误 “depress” 系列
  //     SpeechRec 常把 depressed → “the press”
  // ─────────────────────────────────────
  if (s.includes("depr") || s.includes("the press") || s.includes("to press")) {
    score -= 3;
  }

  // ─────────────────────────────────────
  // 7. 否定表达
  //    · not good → 负向
  //    · not bad → 稍正向
  // ─────────────────────────────────────
  if (s.includes("not ")) {
    // not good / not nice / not beautiful…
    if (stems.some(w => positive[w] !== undefined)) score -= 2;

    // not bad → positive
    if (stems.some(w => w === "bad")) score += 1;
  }

  if (s.includes("don't ") || s.includes("dont ")) {
    if (stems.some(w => positive[w] !== undefined)) score -= 2;
  }

  // ─────────────────────────────────────
  // 8. 最终分类（你的三种模式）
  // ─────────────────────────────────────
  if (score >= 2) return "positive term";
  if (score <= -2) return "pejorative term";
  return "neutral";
}

function drawFlower(cx, cy, size, mood) {
  push();
  translate(cx, cy);

  colorMode(HSB, 360, 100, 100, 100);
  noFill();

  randomSeed(colorSeed);
  const t = millis() * 0.001;
  const baseHue = (colorSeed % 360 + 360) % 360;
  // ✅ 当下情绪视觉强度（不影响累积 moodSharpness）
const pos = max(0, moodBlend);     // positive 强度 0..1
const neu = 1 - abs(moodBlend);    // neutral 强度 0..1
const neg = max(0, -moodBlend);    // negative 强度 0..1

// ✅ 一眼差异：positive 更“大更亮更饱和更不透明”
const bloom = 1 + pos * 0.26;          // 花整体放大
const satMul = 0.55 + pos * 0.75;      // neutral 更灰，positive 更艳
const briMul = 0.78 + pos * 0.30;      // positive 更亮
const alphaMul = 0.55 + pos * 0.75;    // positive 更实，neutral 更淡

  // ─────────────────────────────────
  // 🌸 半透明花瓣底层（最底层装饰）
  // ─────────────────────────────────
  {
    const coreLayers = 6;              // 花瓣层数
    const corePetals = 5;              // 五瓣基底
    const coreSize = size * 0.45;      // 基底半径（可调 0.40–0.55）
    const hueBase = (baseHue + random(-25, 25) + 360) % 360;

    noStroke();

    for (let k = coreLayers; k >= 1; k--) {
      const tCore = k / coreLayers;

      // 随机颜色，但和主花色相关
      const h = hueBase + random(-10, 10);
      const s = lerp(60, 30, tCore);
      const b = lerp(100, 70, tCore);

      // 半透明度
      const alpha = lerp(20, 10, tCore);

      fill(h, s, b, alpha);

      beginShape();
      for (let a = 0; a < TWO_PI; a += 0.05) {
        const wave = sin(a * corePetals) * 0.35;  // 花瓣波浪度
        const r = coreSize * tCore * (1 + wave * 0.6);

        // 微微呼吸动效（保持优雅）
        const pulse = 1 + 0.02 * sin(millis() * 0.001 + k);
        vertex(cos(a) * r * pulse, sin(a) * r * pulse);
      }
      endShape(CLOSE);
    }
  }

  // 花瓣形状基础
  const petals = 8;
  const layers = 5;
  const outerR = size * 0.9 * bloom;
  const innerR = size * 0.1 * bloom;


let baseSharp = 0.45;
let sharp = baseSharp + moodSharpness;  // ✅ 你的累积仍然生效
sharp = constrain(sharp, -1.5, 3.0);

// ✅ 当下视觉：positive 把“尖锐感”压一点，neutral 不变
sharp *= lerp(1.0, 0.55, pos);


  // 花瓣半径函数
  function petalRadius(angle, layerIndex) {
    const baseR = lerp(innerR, outerR, layerIndex / layers);
    const w = sin(angle * petals) * (0.22 + sharp * 0.85);
    return baseR * (1 + w);
  }

  // ─────────────────────────────────
  // (1) 手绘风外轮廓
  // ─────────────────────────────────
  strokeWeight(1);
  stroke((baseHue + 20) % 360, 40, 90, 60);

  const outlineScale = 0.6;

  for (let l = 0; l < 3; l++) {
    beginShape();
    for (let a = 0; a <= TWO_PI + 0.05; a += 0.05) {
      const baseR = petalRadius(a + l * 0.01, layers) * outlineScale;

      let finalR = baseR;
      if (mood === "pejorative term") {
        const spikeFreq = 50;
        const spikeAmp = size * 0.2;
        const wave = abs(sin(a * spikeFreq + t * 3.0));
        finalR = baseR + spikeAmp * wave +
          random(-size * 0.01, size * 0.01);
      }

      vertex(cos(a) * finalR, sin(a) * finalR);
    }
    endShape();
  }

  // ─────────────────────────────────
  // (2) 花瓣叶脉
  // ─────────────────────────────────
  strokeWeight(0.6);
  stroke((baseHue + 10) % 360, 30, 80, 40);

  const veinsPerPetal = 6;
  const veinSteps = 20;

  for (let p = 0; p < petals; p++) {
    const centerAng = p * TWO_PI / petals;

    for (let v = 0; v < veinsPerPetal; v++) {
      const offset = random(-0.25, 0.25);
      const baseAng = centerAng + offset;
      const curveNoiseSeed = random(1000);

      let prevX = null, prevY = null;

      for (let s = 0; s <= 1.0; s += 1.0 / veinSteps) {
        const rMax = petalRadius(baseAng, layers);
        const innerBase = innerR * 0.1;
        const r = lerp(innerBase, rMax * 0.95, s);

        const sideways = (noise(curveNoiseSeed, s * 2.0) - 0.5) * size * 0.04;
        const ang = baseAng + sideways / max(r, 1);

        const x = cos(ang) * r;
        const y = sin(ang) * r;

        if (prevX !== null) line(prevX, prevY, x, y);

        prevX = x;
        prevY = y;
      }
    }
  }

  // ❤️ 小爱心形状
  function drawHeart(dotSize) {
    const r = dotSize * 0.5;
    noStroke();
    ellipse(-r * 0.6, -r * 0.2, r * 1.2, r * 1.2);
    ellipse(r * 0.6, -r * 0.2, r * 1.2, r * 1.2);

    beginShape();
    vertex(-r * 1.2, -r * 0.1);
    vertex(r * 1.2, -r * 0.1);
    vertex(0, r * 1.8);
    endShape(CLOSE);
  }

  // ─────────────────────────────────
  // (3) 花瓣点阵分层（渐变 + 摆动）
  // ─────────────────────────────────
  noStroke();

  for (let L = layers; L > 0; L--) {
    const dots = 200 + L * 50;

    for (let i = 0; i < dots; i++) {
      const a = random(TWO_PI);
      const maxR = petalRadius(a, L);
      const rr = random(maxR * 0.3, maxR);

      const baseX = cos(a) * rr;
      const baseY = sin(a) * rr;

      const radial = rr / outerR;

      const flowSpeed = 0.7;
      const flowAmpR = size * 0.025;
      const flowAmpT = size * 0.03;

      const wobbleR = sin(t * flowSpeed + i * 0.6 + radial * 4.0) * flowAmpR;
      const wobbleT = sin(t * flowSpeed * 1.3 + i * 0.9 + radial * 3.0) * flowAmpT;

      const nx = cos(a);
      const ny = sin(a);
      const tx = -ny;
      const ty = nx;

      const x = baseX + nx * wobbleR + tx * wobbleT;
      const y = baseY + ny * wobbleR + ty * wobbleT;

      let h = (baseHue + random(-10, 10)) % 360;
      let s = lerp(90, 40, radial);
      let b = lerp(100, 50, radial);
      let alpha = lerp(80, 20, radial);

      fill(h, s, b, alpha);

      const baseDot = size * 0.02;
      const dotSize = lerp(baseDot, baseDot * 0.3, radial);

      push();
      translate(x, y);
      rotate(a + 0.3 * sin(t * 0.8 + i));

      if (mood === "pejorative term") {
        beginShape();
        vertex(0, -dotSize * 0.6);
        vertex(-dotSize * 0.5, dotSize * 0.4);
        vertex(dotSize * 0.5, dotSize * 0.4);
        endShape(CLOSE);
      } else if (mood === "positive term") {
        drawHeart(dotSize);
      } else {
        ellipse(0, 0, dotSize);
      }

      pop();
    }
  }

  // ─────────────────────────────────
  // (4) 烟花/蒲公英粒子
  // ─────────────────────────────────
  strokeWeight(1);

  const particleCount = 100;
  for (let i = 0; i < particleCount; i++) {
    const a = random(TWO_PI);
    const r0 = outerR * random(0.9, 1.1);
    const x0 = cos(a) * r0;
    const y0 = sin(a) * r0;

    const baseSpeed = (mood === "pejorative term" ? 2.4 : 1.0);
    const lifeSpeed = baseSpeed * 0.18;
    const life = (t * lifeSpeed + i * 0.13) % 1.0;

    let dx = cos(a) * 0.4;
    let dy = sin(a) * 0.4 - 1.0;
    const len = sqrt(dx * dx + dy * dy);
    dx /= len;
    dy /= len;

    const px = -dy;
    const py = dx;

    const riseDist = size * 0.7;
    const swayAmp = size * 0.06;

    const swayTop = sin(TWO_PI + t * baseSpeed + i * 0.37) * swayAmp;
    const cxTop = x0 + dx * riseDist + px * swayTop;
    const cyTop = y0 + dy * riseDist + py * swayTop;

    function pathAt(uNorm) {
      uNorm = constrain(uNorm, 0, 1);
      const smooth = uNorm * uNorm * (3 - 2 * uNorm);
      const distUp = riseDist * smooth;
      const sway = sin(uNorm * TWO_PI + t * baseSpeed + i * 0.37) * swayAmp;
      return {
        x: x0 + dx * distUp + px * sway,
        y: y0 + dy * distUp + py * sway
      };
    }

    let uHead = (life < 0.7) ? life / 0.7 : 1.0;

    const tailWindow = 0.2;
    const uStart = max(0, uHead - tailWindow);

    const tailSteps = 20;
    let prevPos = null;

    for (let s = 0; s <= tailSteps; s++) {
      const w = s / tailSteps;
      const u = lerp(uStart, uHead, w);
      const pos = pathAt(u);

      const baseAlpha = (life < 0.7) ? 70 : 50;
      const alpha = baseAlpha * w * w;

      if (prevPos) {
        stroke((baseHue + 180) % 360, 40, 90, alpha);
        line(prevPos.x, prevPos.y, pos.x, pos.y);
      }
      prevPos = pos;
    }

    if (life < 0.7) {
      const headPos = pathAt(uHead);
      const u = life / 0.7;
      const bubbleAlpha = lerp(0, 80, u);

      noStroke();
      fill((baseHue + 180) % 360, 50, 100, bubbleAlpha);

      const bubbleSize = size * 0.018 * (1 + 0.3 * sin(t * 2 + i));
      ellipse(headPos.x, headPos.y, bubbleSize);

    } else {
      const u = (life - 0.7) / 0.3;
      const alpha = lerp(70, 0, u);
      const segLen = size * 0.15 * u;

      stroke((baseHue + 180) % 360, 40, 90, alpha);

      for (let k = 0; k < 5; k++) {
        const burstAngle = a + k * (TWO_PI / 5);
        const inner = size * 0.03;
        const sx = cxTop + cos(burstAngle) * inner;
        const sy = cyTop + sin(burstAngle) * inner;
        const ex = cxTop + cos(burstAngle) * (inner + segLen);
        const ey = cyTop + sin(burstAngle) * (inner + segLen);
        line(sx, sy, ex, ey);
      }
    }
  }

  // ─────────────────────────────────
  // (Final Layer) 花芯：多层水彩笔刷（放大 + 最顶层）
  // ─────────────────────────────────
  if (brushImg) {

    const coreR = size * 0.22;    // 稍微增大花芯作用区域
    const stampCount = floor(random(7, 12)); // 更多 stamp（更显眼）

    push();
    imageMode(CENTER);

    for (let s = 0; s < stampCount; s++) {

      // 层次缩放
      const layerScale = lerp(1.0, 0.2, s / stampCount);

      // 随机旋转
      const rot = random(TWO_PI);

      // 偏移（增强“水彩散开”感）
      const offsetA = random(TWO_PI);
      const offsetR = random(coreR * 0.05, coreR * 0.55);
      const xx = cos(offsetA) * offsetR;
      const yy = sin(offsetA) * offsetR;

      // 🌸 放大笔刷（1.5 倍）
      const baseBrushSize = size * random(0.5, 0.8) * layerScale;

      // 颜色分层
      const h = (baseHue + random(-20, 20)) % 360;
      const sat = lerp(85, 60, s / stampCount);
      const bri = lerp(100, 75, s / stampCount);
      const alpha = lerp(95, 45, s / stampCount);

      tint(h, sat, bri, alpha);

      push();
      translate(xx, yy);
      rotate(rot);
      image(brushImg, 0, 0, baseBrushSize, baseBrushSize);
      pop();
    }

    pop();
  }
  colorMode(RGB);
}
