#!/usr/bin/env node
/**
 * Generate studio-quality App Store marketing screenshots for SoloPDF
 * using headless Google Chrome at exact Apple dimensions:
 *   - iPhone 6.7": 1320 x 2868 (ios-1.png .. ios-6.png)
 *   - iPad 13":    2064 x 2752 (ipad-1.png .. ipad-4.png)
 *   - Mac App Store: 2880 x 1800 (mac-1.png .. mac-3.png)
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const OUT_DIR = path.resolve(import.meta.dirname, '..', 'appstore-assets')
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solopdf-shots-'))

const baseCSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", sans-serif;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}
.canvas {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: hidden;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 28px;
  border-radius: 999px;
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.5px;
  margin-bottom: 30px;
}
.headline {
  font-weight: 800;
  text-align: center;
  line-height: 1.12;
  letter-spacing: -0.02em;
}
.subhead {
  text-align: center;
  line-height: 1.4;
  font-weight: 500;
  opacity: 0.82;
}
.phone-frame {
  position: relative;
  background: #14161a;
  border-radius: 108px;
  padding: 26px;
  box-shadow: 0 50px 120px rgba(15, 23, 42, 0.28), 0 0 0 3px rgba(255,255,255,0.22) inset;
}
.phone-screen {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 84px;
  overflow: hidden;
  background: #ffffff;
  display: flex;
  flex-direction: column;
}
.island {
  position: absolute;
  top: 22px;
  left: 50%;
  transform: translateX(-50%);
  width: 220px;
  height: 58px;
  border-radius: 36px;
  background: #0b0c0f;
  z-index: 20;
}
.status-bar {
  height: 98px;
  padding: 28px 66px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 30px;
  font-weight: 600;
  flex-shrink: 0;
}
.tabbar {
  height: 76px;
  padding: 0 28px;
  display: flex;
  align-items: center;
  gap: 14px;
  border-bottom: 2px solid rgba(15,23,42,0.08);
  flex-shrink: 0;
}
.tab-pill {
  padding: 12px 24px;
  border-radius: 16px;
  font-size: 24px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 12px;
}
.toolbar {
  height: 82px;
  padding: 0 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 24px;
  font-weight: 500;
  border-bottom: 2px solid rgba(15,23,42,0.06);
  flex-shrink: 0;
}
.tb-chip {
  padding: 10px 18px;
  border-radius: 14px;
  font-size: 22px;
  font-weight: 600;
}
.progress-bar {
  height: 8px;
  width: 100%;
  background: rgba(15,23,42,0.08);
  position: relative;
  flex-shrink: 0;
}
.progress-fill {
  height: 100%;
  background: #2563eb;
}
.ipad-frame {
  position: relative;
  background: #14161a;
  border-radius: 76px;
  padding: 28px;
  box-shadow: 0 50px 130px rgba(15, 23, 42, 0.3), 0 0 0 3px rgba(255,255,255,0.18) inset;
}
.ipad-screen {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 50px;
  overflow: hidden;
  background: #ffffff;
  display: flex;
  flex-direction: column;
}
.paper-doc {
  background: #fff;
  border-radius: 18px;
  box-shadow: 0 12px 40px rgba(15,23,42,0.08);
  padding: 52px 54px;
  color: #1e293b;
}
.paper-h { font-size: 36px; font-weight: 800; color: #0f172a; margin-bottom: 14px; line-height: 1.25; }
.paper-meta { font-size: 22px; color: #64748b; margin-bottom: 28px; }
.paper-p { font-size: 26px; line-height: 1.72; color: #334155; margin-bottom: 22px; }
.hl-yellow { background: rgba(250, 204, 21, 0.42); padding: 2px 6px; border-radius: 6px; }
.hl-green  { background: rgba(74, 222, 128, 0.36); padding: 2px 6px; border-radius: 6px; }
.hl-blue   { background: rgba(96, 165, 250, 0.34); padding: 2px 6px; border-radius: 6px; }
.card-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
}
.feat-card {
  border-radius: 30px;
  padding: 36px 32px;
  background: #ffffff;
  border: 2px solid rgba(15,23,42,0.06);
  box-shadow: 0 12px 32px rgba(15,23,42,0.05);
}
.feat-icon { font-size: 48px; margin-bottom: 16px; }
.feat-title { font-size: 30px; font-weight: 700; color: #0f172a; margin-bottom: 8px; }
.feat-desc { font-size: 23px; color: #475569; line-height: 1.4; }
`

function page(w, h, bg, inner) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${baseCSS}
    body { width:${w}px; height:${h}px; }
    .canvas { width:${w}px; height:${h}px; background:${bg}; }
  </style></head><body><div class="canvas">${inner}</div></body></html>`
}

function phoneShell(w, h, screenHtml, dark = false) {
  const fg = dark ? '#f1f5f9' : '#0f172a'
  const sbg = dark ? '#111827' : '#f8fafc'
  return `
  <div class="phone-frame" style="width:${w}px;height:${h}px;">
    <div class="phone-screen" style="background:${sbg};color:${fg};">
      <div class="island"></div>
      <div class="status-bar" style="color:${fg};">
        <span>9:41</span>
        <span>5G &nbsp;▮▮▮</span>
      </div>
      ${screenHtml}
    </div>
  </div>`
}

function ipadShell(w, h, screenHtml, dark = false) {
  const fg = dark ? '#f1f5f9' : '#0f172a'
  const sbg = dark ? '#111827' : '#f8fafc'
  return `
  <div class="ipad-frame" style="width:${w}px;height:${h}px;">
    <div class="ipad-screen" style="background:${sbg};color:${fg};">
      <div class="status-bar" style="height:68px;padding:12px 48px 0;font-size:24px;color:${fg};">
        <span>9:41 &nbsp; 周日</span>
        <span>100% ▮</span>
      </div>
      ${screenHtml}
    </div>
  </div>`
}

const iphoneShots = [
  {
    name: 'ios-1.png',
    bg: 'linear-gradient(160deg, #eff6ff 0%, #e0e7ff 52%, #f8fafc 100%)',
    html: `
      <div style="padding:112px 72px 54px;text-align:center;">
        <div class="badge" style="background:#2563eb;color:#fff;">永久免费 · 无广告 · 纯本地</div>
        <div class="headline" style="font-size:88px;color:#0f172a;margin-bottom:26px;">干净极速的<br>PDF 阅读与批注</div>
        <div class="subhead" style="font-size:36px;color:#334155;">不上传云端 · 内购仅自愿赞助，不锁任何功能</div>
      </div>
      ${phoneShell(980, 1980, `
        <div class="tabbar" style="background:#eef2ff;">
          <div class="tab-pill" style="background:#fff;color:#0f172a;box-shadow:0 2px 8px rgba(0,0,0,0.06);">📄 Attention.pdf &nbsp;×</div>
          <div class="tab-pill" style="color:#64748b;">+</div>
        </div>
        <div class="toolbar" style="background:#fff;">
          <span>☰ &nbsp; ‹ &nbsp; <b>4</b> / 15 &nbsp; ›</span>
          <div style="display:flex;gap:12px;">
            <span class="tb-chip" style="background:#eff6ff;color:#1d4ed8;">高亮</span>
            <span class="tb-chip" style="background:#f1f5f9;color:#334155;">签名</span>
            <span class="tb-chip" style="background:#f1f5f9;color:#334155;">MD↓</span>
          </div>
        </div>
        <div style="flex:1;padding:34px;display:flex;flex-direction:column;gap:28px;overflow:hidden;">
          <div class="paper-doc">
            <div class="paper-h">3.2.1 Scaled Dot-Product Attention</div>
            <div class="paper-meta">Vaswani et al. · NeurIPS · 第 4 页</div>
            <div class="paper-p">We compute the dot products of the query with all keys, divide each by √d<sub>k</sub>, and apply a softmax function to obtain <span class="hl-yellow">the weights on the values.</span></div>
            <div class="paper-p"><span class="hl-blue">Multi-head attention allows the model to jointly attend to information</span> from different representation subspaces at different positions.</div>
            <div style="margin:26px 0;padding:24px;border-radius:16px;background:#f8fafc;border:2px solid #e2e8f0;font-family:Georgia,serif;font-size:28px;text-align:center;color:#0f172a;">
              Attention(Q,K,V) = softmax(QK<sup>T</sup> / √d<sub>k</sub>) V
            </div>
            <div class="paper-p">While the two are similar in theoretical complexity, <span class="hl-green">dot-product attention is much faster and more space-efficient</span> in practice using optimized matrix multiplication.</div>
            <div class="paper-p">Instead of performing a single attention function with d<sub>model</sub>-dimensional keys, values and queries, we found it beneficial to linearly project them <i>h</i> times.</div>
          </div>
          <div style="padding:26px 32px;border-radius:22px;background:#eff6ff;border:2px solid #bfdbfe;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:26px;font-weight:700;color:#1e3a8a;">已同步至伴生笔记</div>
              <div style="font-size:22px;color:#3b82f6;margin-top:4px;">Attention.annotations.md</div>
            </div>
            <div style="font-size:26px;font-weight:700;color:#2563eb;">3 条批注 →</div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:28%;"></div></div>
      `)}
    `,
  },
  {
    name: 'ios-2.png',
    bg: 'linear-gradient(160deg, #ecfdf5 0%, #d1fae5 45%, #f8fafc 100%)',
    html: `
      <div style="padding:112px 72px 54px;text-align:center;">
        <div class="badge" style="background:#059669;color:#fff;">高亮即 Markdown 笔记</div>
        <div class="headline" style="font-size:88px;color:#0f172a;margin-bottom:26px;">划重点自动生成<br>.annotations.md</div>
        <div class="subhead" style="font-size:36px;color:#334155;">直连 Obsidian / SoloMD / Git · 深链一键跳回原文</div>
      </div>
      ${phoneShell(980, 1980, `
        <div class="tabbar" style="background:#f0fdf4;">
          <div class="tab-pill" style="background:#fff;color:#0f172a;">📝 伴生笔记</div>
          <div class="tab-pill" style="color:#64748b;">Attention.pdf</div>
        </div>
        <div style="flex:1;padding:34px;display:flex;flex-direction:column;gap:24px;overflow:hidden;">
          <div style="background:#fff;border-radius:24px;padding:36px;border:2px solid #d1fae5;box-shadow:0 10px 30px rgba(5,150,105,0.08);">
            <div style="font-size:22px;color:#059669;font-weight:700;margin-bottom:14px;">● 黄色高亮 · 第 4 页</div>
            <div style="font-size:27px;line-height:1.55;color:#0f172a;border-left:8px solid #facc15;padding-left:20px;margin-bottom:18px;">
              "the weights on the values."
            </div>
            <div style="font-size:23px;color:#475569;margin-bottom:18px;">笔记：缩放因子 √d<sub>k</sub> 避免 softmax 进入梯度饱和区。</div>
            <div style="display:inline-block;padding:10px 18px;border-radius:12px;background:#eff6ff;color:#2563eb;font-size:21px;font-family:monospace;">solopdf://Attention.pdf#p=4</div>
          </div>
          <div style="background:#fff;border-radius:24px;padding:36px;border:2px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.05);">
            <div style="font-size:22px;color:#2563eb;font-weight:700;margin-bottom:14px;">● 蓝色高亮 · 第 4 页</div>
            <div style="font-size:27px;line-height:1.55;color:#0f172a;border-left:8px solid #60a5fa;padding-left:20px;margin-bottom:18px;">
              "Multi-head attention allows the model to jointly attend to information..."
            </div>
            <div style="display:inline-block;padding:10px 18px;border-radius:12px;background:#eff6ff;color:#2563eb;font-size:21px;font-family:monospace;">solopdf://Attention.pdf#p=4</div>
          </div>
          <div style="background:#0f172a;border-radius:24px;padding:34px;color:#e2e8f0;font-family:Menlo,monospace;font-size:22px;line-height:1.7;">
            <div style="color:#34d399;margin-bottom:8px;"># Attention.annotations.md</div>
            <div>&gt; Multi-head attention...</div>
            <div style="color:#94a3b8;">#论文 #Transformer #精读</div>
            <div style="color:#60a5fa;">[跳回原文 p.4](solopdf://...)</div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:62%;background:#059669;"></div></div>
      `)}
    `,
  },
  {
    name: 'ios-3.png',
    bg: 'linear-gradient(160deg, #fff7ed 0%, #ffedd5 45%, #f8fafc 100%)',
    html: `
      <div style="padding:112px 72px 54px;text-align:center;">
        <div class="badge" style="background:#ea580c;color:#fff;">Fill & Sign</div>
        <div class="headline" style="font-size:88px;color:#0f172a;margin-bottom:26px;">本地手写签名库<br>单击即放 · 矢量清晰</div>
        <div class="subhead" style="font-size:36px;color:#334155;">支持手指与 Apple Pencil · 兼容扁平化导出</div>
      </div>
      ${phoneShell(980, 1980, `
        <div class="toolbar" style="background:#fff7ed;">
          <span>合同签署.pdf</span>
          <span class="tb-chip" style="background:#ea580c;color:#fff;">✍ 签名</span>
        </div>
        <div style="flex:1;padding:34px;display:flex;flex-direction:column;gap:28px;">
          <div class="paper-doc">
            <div class="paper-h">保密协议（NDA）</div>
            <div class="paper-p">甲方与乙方确认以上条款，并同意所有文档仅在本地设备审阅与签署，不经过任何第三方服务器。</div>
            <div style="margin-top:44px;border-top:2px dashed #cbd5e1;padding-top:28px;display:flex;justify-content:space-between;align-items:flex-end;">
              <div>
                <div style="font-size:22px;color:#64748b;margin-bottom:10px;">签署人（乙方）：</div>
                <svg width="340" height="120" viewBox="0 0 340 120">
                  <path d="M18 88 C 46 18, 72 10, 82 78 C 90 105, 118 42, 138 66 C 154 84, 178 46, 204 68 C 230 90, 268 48, 322 58" stroke="#1e3a8a" stroke-width="7" fill="none" stroke-linecap="round"/>
                </svg>
              </div>
              <div style="font-size:22px;color:#64748b;">2026-12-27</div>
            </div>
            <div style="margin-top:28px;display:flex;gap:18px;font-size:24px;">
              <span style="padding:10px 20px;border-radius:12px;background:#fef2f2;color:#dc2626;font-weight:700;">✓ 已确认</span>
              <span style="padding:10px 20px;border-radius:12px;background:#f0fdf4;color:#16a34a;font-weight:700;">✓ 同意条款</span>
            </div>
          </div>
          <div style="background:#fff;border-radius:28px;padding:34px;border:2px solid #fed7aa;box-shadow:0 16px 40px rgba(234,88,12,0.12);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:22px;">
              <span style="font-size:28px;font-weight:800;color:#0f172a;">我的本地签名库</span>
              <span style="font-size:22px;color:#ea580c;font-weight:600;">S · M · L</span>
            </div>
            <div style="background:#fffaf5;border:2px dashed #fdba74;border-radius:20px;height:200px;display:flex;align-items:center;justify-content:center;margin-bottom:22px;">
              <svg width="420" height="140" viewBox="0 0 340 120">
                <path d="M18 88 C 46 18, 72 10, 82 78 C 90 105, 118 42, 138 66 C 154 84, 178 46, 204 68 C 230 90, 268 48, 322 58" stroke="#0f172a" stroke-width="7" fill="none" stroke-linecap="round"/>
              </svg>
            </div>
            <div style="display:flex;gap:18px;justify-content:center;">
              <span style="width:44px;height:44px;border-radius:50%;background:#0f172a;display:inline-block;border:4px solid #fff;box-shadow:0 0 0 3px #ea580c;"></span>
              <span style="width:44px;height:44px;border-radius:50%;background:#1e3a8a;display:inline-block;"></span>
              <span style="width:44px;height:44px;border-radius:50%;background:#dc2626;display:inline-block;"></span>
            </div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:85%;background:#ea580c;"></div></div>
      `)}
    `,
  },
  {
    name: 'ios-4.png',
    bg: 'linear-gradient(160deg, #f5f3ff 0%, #ede9fe 45%, #f8fafc 100%)',
    html: `
      <div style="padding:112px 72px 54px;text-align:center;">
        <div class="badge" style="background:#7c3aed;color:#fff;">拍照扫描转 PDF</div>
        <div class="headline" style="font-size:88px;color:#0f172a;margin-bottom:26px;">书架一键连拍<br>图片离线合成 PDF</div>
        <div class="subhead" style="font-size:36px;color:#334155;">调整页序 · 自定义 DPI · 支持相册多选</div>
      </div>
      ${phoneShell(980, 1980, `
        <div class="toolbar" style="background:#f5f3ff;">
          <span style="font-weight:800;">SoloPDF 书架</span>
          <span class="tb-chip" style="background:#7c3aed;color:#fff;">📷 拍照转 PDF</span>
        </div>
        <div style="flex:1;padding:34px;display:flex;flex-direction:column;gap:28px;">
          <div style="background:#fff;border-radius:26px;padding:32px;border:2px solid #ddd6fe;">
            <div style="font-size:28px;font-weight:800;margin-bottom:24px;">已拍摄 4 页文档</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:22px;">
              ${[1,2,3,4].map(i => `
                <div style="background:#f8fafc;border-radius:18px;padding:24px;border:2px solid #e2e8f0;">
                  <div style="height:260px;background:#fff;border-radius:12px;border:1px solid #cbd5e1;padding:20px;display:flex;flex-direction:column;gap:14px;">
                    <div style="height:18px;width:65%;background:#cbd5e1;border-radius:6px;"></div>
                    <div style="height:12px;width:95%;background:#e2e8f0;border-radius:4px;"></div>
                    <div style="height:12px;width:88%;background:#e2e8f0;border-radius:4px;"></div>
                    <div style="height:12px;width:92%;background:#e2e8f0;border-radius:4px;"></div>
                    <div style="height:12px;width:72%;background:#e2e8f0;border-radius:4px;"></div>
                  </div>
                  <div style="margin-top:14px;display:flex;justify-content:space-between;font-size:22px;color:#475569;">
                    <b>第 ${i} 页</b><span>↑ ↓ ×</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
          <div style="background:#7c3aed;color:#fff;border-radius:22px;padding:30px;text-align:center;font-size:32px;font-weight:800;box-shadow:0 14px 30px rgba(124,58,237,0.3);">
            生成 PDF 并立即打开（200 DPI）
          </div>
        </div>
      `)}
    `,
  },
  {
    name: 'ios-5.png',
    bg: 'linear-gradient(160deg, #0f172a 0%, #1e293b 55%, #020617 100%)',
    html: `
      <div style="padding:112px 72px 54px;text-align:center;">
        <div class="badge" style="background:rgba(96,165,250,0.2);color:#93c5fd;border:2px solid rgba(147,197,253,0.3);">Kindle 级阅读体验</div>
        <div class="headline" style="font-size:88px;color:#f8fafc;margin-bottom:26px;">点击边缘轻松翻页<br>护眼深色 · 进度直达</div>
        <div class="subhead" style="font-size:36px;color:#cbd5e1;">支持 PDF · EPUB · MOBI · FB2 · 漫画</div>
      </div>
      ${phoneShell(980, 1980, `
        <div class="tabbar" style="background:#0f172a;border-color:rgba(255,255,255,0.08);">
          <div class="tab-pill" style="background:#1e293b;color:#f8fafc;">📖 设计心理学.epub</div>
          <div class="tab-pill" style="color:#94a3b8;">+</div>
        </div>
        <div style="flex:1;position:relative;padding:48px 54px;display:flex;flex-direction:column;justify-content:center;">
          <div style="position:absolute;left:0;top:0;bottom:0;width:19%;background:rgba(59,130,246,0.12);border-right:2px dashed rgba(96,165,250,0.45);display:flex;align-items:center;justify-content:center;color:#93c5fd;font-size:26px;font-weight:700;text-align:center;">‹<br>上<br>一<br>页</div>
          <div style="position:absolute;right:0;top:0;bottom:0;width:19%;background:rgba(59,130,246,0.12);border-left:2px dashed rgba(96,165,250,0.45);display:flex;align-items:center;justify-content:center;color:#93c5fd;font-size:26px;font-weight:700;text-align:center;">›<br>下<br>一<br>页</div>
          <div style="font-size:40px;font-weight:800;color:#f8fafc;margin-bottom:28px;text-align:center;">第一章 日用品的设计</div>
          <div style="font-size:28px;line-height:1.9;color:#cbd5e1;text-align:justify;padding:0 150px;">
            好的设计其实比坏的设计更容易让人忽视，因为好的设计是那么自然、契合需求，让使用者根本不会注意到它的存在。<br><br>
            可见性与意符是人机交互中最重要的两个原则：用户一眼就能明白哪里可以点击、下一步会发生什么。
          </div>
          <div style="margin-top:64px;text-align:center;color:#64748b;font-size:24px;">第 128 页 / 312 页 · 41%</div>
        </div>
        <div class="progress-bar" style="background:rgba(255,255,255,0.1);"><div class="progress-fill" style="width:41%;background:#60a5fa;"></div></div>
      `, true)}
    `,
  },
  {
    name: 'ios-6.png',
    bg: 'linear-gradient(160deg, #f8fafc 0%, #e2e8f0 60%, #eff6ff 100%)',
    html: `
      <div style="padding:112px 72px 60px;text-align:center;">
        <div class="badge" style="background:#0f172a;color:#fff;">全离线 · 严格 Copy-out</div>
        <div class="headline" style="font-size:88px;color:#0f172a;margin-bottom:26px;">20 合 1 文档工具箱<br>原文件永不修改</div>
        <div class="subhead" style="font-size:36px;color:#334155;">全部在本地设备完成 · 零上传 · 永久免费</div>
      </div>
      <div style="width:1160px;display:grid;grid-template-columns:1fr 1fr;gap:30px;padding:10px 0;">
        ${[
          ['🧹', '扫描纠偏去阴影', 'Auto-Deskew + Sauvola 黑白二值化，拍照瞬间变清晰'],
          ['🔍', '视觉叠印对比', '红青像素叠印 + A↔B 闪烁对比，轻松找出合同改动'],
          ['📎', '合并 · 拆分 · 拼版', '自由重排页序、N-up 多页合一与小册子骑马钉'],
          ['🔤', '离线 OCR 文字识别', '调用系统原生 Vision 引擎，扫描件秒变可搜索文本'],
          ['⬛', '真涂黑密文脱敏', '底层剔除文字流，绝非画个黑框糊弄人'],
          ['📚', '多格式电子书架', 'PDF · EPUB · MOBI · FB2 · TXT · CBZ 漫画全支持'],
          ['✨', '水印与 Bates 编号', '中英文平铺水印、透明 PNG 印章与编号导出'],
          ['💝', '永久免费无广告', '无订阅无弹窗，可选打赏仅用于支持独立开发'],
        ].map(([icon, title, desc]) => `
          <div class="feat-card" style="padding:62px 44px;">
            <div class="feat-icon" style="font-size:66px;margin-bottom:20px;">${icon}</div>
            <div class="feat-title" style="font-size:38px;margin-bottom:16px;">${title}</div>
            <div class="feat-desc" style="font-size:28px;line-height:1.5;">${desc}</div>
          </div>
        `).join('')}
      </div>
      <div style="margin-top:56px;padding:26px 52px;border-radius:999px;background:#0f172a;color:#f8fafc;font-size:30px;font-weight:700;letter-spacing:1px;">
        开源透明 · 无需账号 · 零追踪 · 全平台同步
      </div>
    `,
  },
]

const ipadShots = [
  {
    name: 'ipad-1.png',
    bg: 'linear-gradient(155deg, #eff6ff 0%, #dbeafe 45%, #f8fafc 100%)',
    html: `
      <div style="padding:110px 100px 60px;text-align:center;">
        <div class="badge" style="background:#2563eb;color:#fff;font-size:34px;padding:14px 34px;">永久免费 · 无广告 · 纯本地</div>
        <div class="headline" style="font-size:108px;color:#0f172a;margin-bottom:28px;">大屏 PDF 阅读与批注工作台</div>
        <div class="subhead" style="font-size:42px;color:#334155;">不上传云端 · 内购仅为自愿赞助，不锁任何功能</div>
      </div>
      ${ipadShell(1760, 2120, `
        <div class="tabbar" style="height:68px;background:#eef2ff;">
          <div class="tab-pill" style="background:#fff;color:#0f172a;">📄 Attention.pdf &nbsp;×</div>
          <div class="tab-pill" style="color:#64748b;">📄 Design.epub</div>
          <div class="tab-pill" style="color:#64748b;">+</div>
        </div>
        <div class="toolbar" style="height:74px;background:#fff;">
          <span>目录 · 缩略图 · 批注 &nbsp;|&nbsp; ‹ &nbsp; <b>4</b> / 15 &nbsp; ›</span>
          <div style="display:flex;gap:14px;">
            <span class="tb-chip" style="background:#eff6ff;color:#1d4ed8;">适宽</span>
            <span class="tb-chip" style="background:#f1f5f9;">高亮</span>
            <span class="tb-chip" style="background:#f1f5f9;">✍ 签名</span>
            <span class="tb-chip" style="background:#f1f5f9;">MD↓</span>
          </div>
        </div>
        <div style="flex:1;display:flex;overflow:hidden;">
          <div style="width:420px;background:#f1f5f9;border-right:2px solid #e2e8f0;padding:34px;font-size:25px;color:#334155;line-height:2.2;">
            <div style="font-weight:800;color:#0f172a;margin-bottom:10px;">目录大纲</div>
            <div>1 Introduction</div>
            <div>2 Background</div>
            <div style="color:#2563eb;font-weight:700;background:#dbeafe;padding:0 16px;border-radius:10px;">3 Model Architecture</div>
            <div style="padding-left:24px;">3.1 Encoder & Decoder</div>
            <div style="padding-left:24px;">3.2 Attention</div>
            <div>4 Why Self-Attention</div>
            <div>5 Training</div>
            <div>6 Results</div>
            <div>7 Conclusion</div>
          </div>
          <div style="flex:1;padding:48px;background:#e2e8f0;">
            <div class="paper-doc" style="height:100%;">
              <div class="paper-h" style="font-size:44px;">3.2.1 Scaled Dot-Product Attention</div>
              <div class="paper-meta">Vaswani et al. · NeurIPS · 第 4 页</div>
              <div class="paper-p" style="font-size:30px;">We compute the dot products of the query with all keys, divide each by √d<sub>k</sub>, and apply a softmax function to obtain <span class="hl-yellow">the weights on the values.</span></div>
              <div class="paper-p" style="font-size:30px;"><span class="hl-blue">Multi-head attention allows the model to jointly attend to information</span> from different representation subspaces at different positions.</div>
              <div style="margin:36px 0;padding:34px;border-radius:18px;background:#f8fafc;border:2px solid #cbd5e1;font-family:Georgia,serif;font-size:36px;text-align:center;">
                Attention(Q,K,V) = softmax(QK<sup>T</sup> / √d<sub>k</sub>) V
              </div>
              <div class="paper-p" style="font-size:30px;">While the two are similar in theoretical complexity, <span class="hl-green">dot-product attention is much faster and more space-efficient</span> in practice.</div>
            </div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:28%;"></div></div>
      `)}
    `,
  },
  {
    name: 'ipad-2.png',
    bg: 'linear-gradient(155deg, #ecfdf5 0%, #d1fae5 45%, #f8fafc 100%)',
    html: `
      <div style="padding:110px 100px 60px;text-align:center;">
        <div class="badge" style="background:#059669;color:#fff;font-size:34px;padding:14px 34px;">高亮即 Markdown 笔记</div>
        <div class="headline" style="font-size:108px;color:#0f172a;margin-bottom:28px;">左看原文 · 右出笔记</div>
        <div class="subhead" style="font-size:42px;color:#334155;">伴生 .annotations.md · 无缝配合 Obsidian 与 SoloMD</div>
      </div>
      ${ipadShell(1760, 2120, `
        <div style="flex:1;display:grid;grid-template-columns:1.1fr 0.9fr;overflow:hidden;">
          <div style="padding:48px;background:#f1f5f9;border-right:3px solid #cbd5e1;">
            <div class="paper-doc" style="height:100%;">
              <div class="paper-h" style="font-size:40px;">论文核心结论</div>
              <div class="paper-p" style="font-size:29px;"><span class="hl-yellow">The Transformer is the first transduction model relying entirely on self-attention</span> to compute representations of its input and output.</div>
              <div class="paper-p" style="font-size:29px;"><span class="hl-green">It achieves 28.4 BLEU on the WMT 2014 English-to-German translation task</span>, improving over the existing best results by over 2 BLEU.</div>
              <div class="paper-p" style="font-size:29px;"><span class="hl-blue">Training takes significantly less time</span> to reach state-of-the-art quality on eight GPUs.</div>
            </div>
          </div>
          <div style="padding:48px;background:#0f172a;color:#e2e8f0;font-family:Menlo,monospace;font-size:25px;line-height:1.8;">
            <div style="color:#34d399;font-size:30px;font-weight:700;margin-bottom:24px;"># Attention.annotations.md</div>
            <div style="margin-bottom:28px;">
              <div style="color:#facc15;">## p.2 · 黄色高亮</div>
              <div>&gt; The Transformer is the first transduction model...</div>
              <div style="color:#60a5fa;">[跳转原文](solopdf://p=2)</div>
            </div>
            <div style="margin-bottom:28px;">
              <div style="color:#4ade80;">## p.8 · 绿色高亮</div>
              <div>&gt; It achieves 28.4 BLEU on WMT 2014...</div>
              <div style="color:#60a5fa;">[跳转原文](solopdf://p=8)</div>
            </div>
            <div>
              <div style="color:#94a3b8;">#论文 #Transformer #精读卡</div>
            </div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:58%;background:#059669;"></div></div>
      `)}
    `,
  },
  {
    name: 'ipad-3.png',
    bg: 'linear-gradient(155deg, #fff7ed 0%, #ffedd5 45%, #f8fafc 100%)',
    html: `
      <div style="padding:110px 100px 60px;text-align:center;">
        <div class="badge" style="background:#ea580c;color:#fff;font-size:34px;padding:14px 34px;">Fill & Sign</div>
        <div class="headline" style="font-size:108px;color:#0f172a;margin-bottom:28px;">Apple Pencil 手写签名与填表</div>
        <div class="subhead" style="font-size:42px;color:#334155;">本地矢量签名库 · 单击落章 · 兼容扁平化导出</div>
      </div>
      ${ipadShell(1760, 2120, `
        <div style="flex:1;padding:60px;background:#fff7ed;display:flex;flex-direction:column;gap:40px;align-items:center;justify-content:center;">
          <div class="paper-doc" style="width:100%;max-width:1380px;">
            <div class="paper-h" style="font-size:46px;">合同签署与确认单</div>
            <div class="paper-p" style="font-size:30px;">所有填写内容与手写签名均保存在您的本地设备，支持一键撤销（⌘Z）与 Copy-out 扁平化导出副本。</div>
            <div style="margin-top:44px;display:flex;justify-content:space-between;align-items:flex-end;border-top:2px dashed #cbd5e1;padding-top:34px;">
              <svg width="460" height="150" viewBox="0 0 340 120">
                <path d="M18 88 C 46 18, 72 10, 82 78 C 90 105, 118 42, 138 66 C 154 84, 178 46, 204 68 C 230 90, 268 48, 322 58" stroke="#1e3a8a" stroke-width="7" fill="none" stroke-linecap="round"/>
              </svg>
              <div style="font-size:30px;color:#16a34a;font-weight:800;">✓ 2026-12-27 已签署</div>
            </div>
          </div>
          <div style="background:#fff;border-radius:32px;padding:44px;width:100%;max-width:1380px;border:2px solid #fed7aa;box-shadow:0 20px 50px rgba(234,88,12,0.12);display:flex;align-items:center;justify-content:space-between;">
            <div>
              <div style="font-size:34px;font-weight:800;">本地签名库 · 三色墨水</div>
              <div style="font-size:26px;color:#64748b;margin-top:8px;">任意缩放保持矢量锐利，支持白框遮盖与快捷勾选符</div>
            </div>
            <div style="display:flex;gap:22px;">
              <span style="padding:18px 34px;border-radius:18px;background:#ea580c;color:#fff;font-size:28px;font-weight:700;">+ 新建签名</span>
            </div>
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:82%;background:#ea580c;"></div></div>
      `)}
    `,
  },
  {
    name: 'ipad-4.png',
    bg: 'linear-gradient(155deg, #f8fafc 0%, #e2e8f0 60%, #eff6ff 100%)',
    html: `
      <div style="padding:110px 100px 60px;text-align:center;">
        <div class="badge" style="background:#0f172a;color:#fff;font-size:34px;padding:14px 34px;">全离线 · 严格 Copy-out</div>
        <div class="headline" style="font-size:108px;color:#0f172a;margin-bottom:28px;">20 合 1 离线 PDF 工具箱</div>
        <div class="subhead" style="font-size:42px;color:#334155;">永久免费无广告 · 原文件永不修改</div>
      </div>
      <div style="width:1760px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:38px;padding-top:30px;">
        ${[
          ['🧹', '扫描纠偏去阴影', 'Auto-Deskew 自动扶正 + Sauvola 自适应二值化'],
          ['🔍', '视觉叠印对比', '红青像素叠印与 A↔B 闪烁对比合同细节'],
          ['📷', '拍照 / 图片转 PDF', '多页连拍、调整顺序与自定义 DPI 合成'],
          ['📎', '合并 · 拆分 · 拼版', '自由重排页序、N-up 与小册子骑马钉'],
          ['🔤', '离线 OCR 文字识别', '原生 Vision 引擎，扫描件变可搜索文本'],
          ['⬛', '真涂黑密文脱敏', '彻底删除底层文字流，安全可靠'],
          ['📚', '统一多格式书架', 'PDF / EPUB / MOBI / FB2 / TXT / CBZ'],
          ['✨', '水印与 Bates 编号', '平铺文字/图片水印与法律编号导出'],
          ['💝', '永久免费 · 自愿赞助', '内购仅为打赏支持，不锁任何功能'],
        ].map(([icon, title, desc]) => `
          <div class="feat-card" style="padding:56px 46px;">
            <div class="feat-icon" style="font-size:70px;margin-bottom:22px;">${icon}</div>
            <div class="feat-title" style="font-size:40px;margin-bottom:16px;">${title}</div>
            <div class="feat-desc" style="font-size:30px;line-height:1.5;">${desc}</div>
          </div>
        `).join('')}
      </div>
    `,
  },
]

function macShell(w, h, tabsHtml, toolbarHtml, bodyHtml, dark = false) {
  const sbg = dark ? '#161618' : '#f3f3f5'
  const chrome = dark ? '#252529' : '#ebebf0'
  const panel = dark ? '#1f1f22' : '#ffffff'
  const border = dark ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.10)'
  const fg = dark ? '#ececf0' : '#1d1d1f'
  return `
  <div style="width:${w}px;height:${h}px;border-radius:28px;background:${sbg};overflow:hidden;box-shadow:0 55px 140px rgba(15,23,42,${dark ? '0.6' : '0.26'}), 0 0 0 2px ${dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.75)'} inset;display:flex;flex-direction:column;border:1px solid ${border};color:${fg};">
    <div style="height:68px;background:${chrome};border-bottom:1.5px solid ${border};display:flex;align-items:flex-end;padding:0 28px;gap:14px;flex-shrink:0;">
      <div style="display:flex;gap:14px;align-self:center;margin-right:22px;">
        <span style="width:20px;height:20px;border-radius:50%;background:#ff5f57;display:inline-block;"></span>
        <span style="width:20px;height:20px;border-radius:50%;background:#febc2e;display:inline-block;"></span>
        <span style="width:20px;height:20px;border-radius:50%;background:#28c840;display:inline-block;"></span>
      </div>
      ${tabsHtml}
    </div>
    <div style="height:70px;background:${chrome};border-bottom:1.5px solid ${border};display:flex;align-items:center;justify-content:space-between;padding:0 28px;font-size:22px;font-weight:500;flex-shrink:0;">
      ${toolbarHtml}
    </div>
    <div style="flex:1;display:flex;min-height:0;background:${dark ? '#161618' : '#f3f3f5'};position:relative;">
      ${bodyHtml}
    </div>
  </div>`
}

const macShots = [
  {
    name: 'mac-1.png',
    bg: 'linear-gradient(145deg, #eff6ff 0%, #e0e7ff 48%, #f8fafc 100%)',
    html: `
      <div style="padding:84px 120px 44px;text-align:center;">
        <div class="badge" style="background:#2563eb;color:#fff;font-size:26px;padding:10px 26px;margin-bottom:24px;">永久免费 · 开源 MIT · 零广告 · ~24 MB 原生</div>
        <div class="headline" style="font-size:84px;color:#0f172a;margin-bottom:18px;">高亮即笔记，自动存为普通 Markdown</div>
        <div class="subhead" style="font-size:32px;color:#334155;">每一条高亮与截图都实时同步至同目录 .annotations.md · SoloMD / Obsidian / Git 直接互通</div>
      </div>
      ${macShell(
        2460,
        1300,
        `
          <div style="background:#fff;color:#1d1d1f;padding:12px 26px;border-radius:14px 14px 0 0;font-size:21px;font-weight:600;border:1.5px solid rgba(0,0,0,0.09);border-bottom:none;display:flex;align-items:center;gap:12px;">
            <span>Attention_Is_All_You_Need.pdf</span><span style="opacity:.45;">×</span>
          </div>
          <div style="color:#64748b;padding:12px 22px;font-size:21px;">form-irs-w9.pdf</div>
          <div style="color:#64748b;padding:12px 22px;font-size:21px;">ISO-32000-1.pdf</div>
          <div style="color:#64748b;padding:12px 18px;font-size:26px;">+</div>
        `,
        `
          <div style="display:flex;align-items:center;gap:20px;color:#334155;">
            <span>◧</span><span>‹</span>
            <span style="background:#fff;border:1.5px solid rgba(0,0,0,0.12);border-radius:10px;padding:5px 18px;font-variant-numeric:tabular-nums;color:#0f172a;">4</span>
            <span style="color:#64748b;">/ 15</span><span>›</span>
            <span style="width:1.5px;height:28px;background:rgba(0,0,0,0.12);"></span>
            <span>−</span><span>125%</span><span>+</span><span>适宽</span>
          </div>
          <div style="display:flex;align-items:center;gap:16px;">
            <span style="font-size:20px;color:#475569;background:rgba(47,99,235,0.09);padding:7px 16px;border-radius:999px;">批注 → Attention.annotations.md</span>
            <span style="padding:7px 16px;border-radius:10px;background:#fff;border:1.5px solid rgba(0,0,0,0.1);font-size:20px;">MD↓</span>
            <span style="padding:7px 16px;border-radius:10px;background:#fff;border:1.5px solid rgba(0,0,0,0.1);font-size:20px;">工具箱</span>
          </div>
        `,
        `
          <div style="width:580px;background:#fff;border-right:1.5px solid rgba(0,0,0,0.09);display:flex;flex-direction:column;flex-shrink:0;">
            <div style="display:flex;border-bottom:1.5px solid rgba(0,0,0,0.08);font-size:21px;font-weight:500;">
              <div style="flex:1;text-align:center;padding:18px 0;color:#64748b;">目录</div>
              <div style="flex:1;text-align:center;padding:18px 0;color:#64748b;">缩略图</div>
              <div style="flex:1;text-align:center;padding:18px 0;color:#2f63eb;box-shadow:inset 0 -4px 0 #2f63eb;font-weight:600;">批注 <span style="background:rgba(47,99,235,0.12);padding:2px 10px;border-radius:999px;font-size:18px;">3</span></div>
            </div>
            <div style="padding:22px;display:flex;flex-direction:column;gap:18px;">
              <div style="border:1.5px solid rgba(0,0,0,0.09);border-radius:16px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="border-left:5px solid #facc15;padding-left:14px;font-size:20px;line-height:1.5;color:#1e293b;margin-bottom:10px;">obtain the weights on the values.</div>
                <div style="font-size:19px;color:#475569;">缩放因子 √dₖ 防止点积过大导致 Softmax 梯度消失。</div>
                <div style="font-size:17px;color:#94a3b8;margin-top:12px;">p.4 · #核心方法 · solopdf://</div>
              </div>
              <div style="border:1.5px solid rgba(0,0,0,0.09);border-radius:16px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="border-left:5px solid #60a5fa;padding-left:14px;font-size:20px;line-height:1.5;color:#1e293b;margin-bottom:10px;">Multi-head attention allows the model to jointly attend to information</div>
                <div style="font-size:19px;color:#475569;">不同子空间并行捕获局部与长程依赖。</div>
                <div style="font-size:17px;color:#94a3b8;margin-top:12px;">p.4 · #实验结论</div>
              </div>
              <div style="border:1.5px solid rgba(47,99,235,0.28);background:#f8faff;border-radius:16px;padding:20px;">
                <div style="font-size:19px;font-weight:700;color:#1e40af;margin-bottom:6px;">📝 论文精读卡已自动同步</div>
                <div style="font-size:18px;color:#475569;line-height:1.45;">可在 SoloMD / Obsidian 中直接编辑，窗口切回即时更新。</div>
              </div>
            </div>
          </div>
          <div style="flex:1;display:flex;justify-content:center;align-items:flex-start;padding:44px 80px;overflow:hidden;">
            <div style="width:1420px;background:#fff;border-radius:6px;padding:74px 86px;box-shadow:0 2px 8px rgba(0,0,0,0.06), 0 18px 54px rgba(15,23,42,0.10);color:#1e293b;">
              <div style="font-size:40px;font-weight:800;color:#0f172a;margin-bottom:12px;">3.2.1 Scaled Dot-Product Attention</div>
              <div style="font-size:22px;color:#64748b;margin-bottom:36px;">Vaswani et al. · Advances in Neural Information Processing Systems · p.4</div>
              <div style="font-size:28px;line-height:1.75;color:#334155;margin-bottom:30px;">
                We compute the dot products of the query with all keys, divide each by √d<sub>k</sub>, and apply a softmax function to <span style="background:rgba(250,204,21,0.42);padding:3px 6px;border-radius:6px;">obtain the weights on the values.</span> In practice, we compute the attention function on a set of queries simultaneously, packed together into a matrix Q.
              </div>
              <div style="background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:16px;padding:34px;text-align:center;font-family:Georgia,serif;font-size:38px;color:#0f172a;margin:34px 0;">
                Attention(Q, K, V) = softmax(QK<sup>T</sup> / √d<sub>k</sub>) V
              </div>
              <div style="font-size:28px;line-height:1.75;color:#334155;">
                <span style="background:rgba(96,165,250,0.30);padding:3px 6px;border-radius:6px;">Multi-head attention allows the model to jointly attend to information</span> from different representation subspaces at different positions. With a single attention head, averaging inhibits this.
              </div>
            </div>
          </div>
          <div style="position:absolute;left:0;right:0;bottom:0;height:8px;background:rgba(15,23,42,0.08);">
            <div style="width:27%;height:100%;background:#2f63eb;"></div>
          </div>
        `
      )}
    `,
  },
  {
    name: 'mac-2.png',
    bg: 'linear-gradient(145deg, #ecfdf5 0%, #e0f2fe 52%, #f8fafc 100%)',
    html: `
      <div style="padding:84px 120px 44px;text-align:center;">
        <div class="badge" style="background:#0f766e;color:#fff;font-size:26px;padding:10px 26px;margin-bottom:24px;">Fill &amp; Sign · 严格 Copy-out</div>
        <div class="headline" style="font-size:84px;color:#0f172a;margin-bottom:18px;">表单填写与矢量签名，原文件永不修改</div>
        <div class="subhead" style="font-size:32px;color:#334155;">支持 AcroForm 交互表单 · 白框遮盖与 ✓/✗ 填表 · 本地手写签名库 · 一键扁平化导出副本</div>
      </div>
      ${macShell(
        2460,
        1300,
        `
          <div style="color:#64748b;padding:12px 22px;font-size:21px;">Attention_Is_All_You_Need.pdf</div>
          <div style="background:#fff;color:#1d1d1f;padding:12px 26px;border-radius:14px 14px 0 0;font-size:21px;font-weight:600;border:1.5px solid rgba(0,0,0,0.09);border-bottom:none;display:flex;align-items:center;gap:12px;">
            <span>form-irs-w9.pdf</span><span style="opacity:.45;">×</span>
          </div>
          <div style="color:#64748b;padding:12px 22px;font-size:21px;">ISO-32000-1.pdf</div>
          <div style="color:#64748b;padding:12px 18px;font-size:26px;">+</div>
        `,
        `
          <div style="display:flex;align-items:center;gap:20px;color:#334155;">
            <span>◧</span><span>‹</span>
            <span style="background:#fff;border:1.5px solid rgba(0,0,0,0.12);border-radius:10px;padding:5px 18px;color:#0f172a;">1</span>
            <span style="color:#64748b;">/ 6</span><span>›</span>
            <span style="width:1.5px;height:28px;background:rgba(0,0,0,0.12);"></span>
            <span style="padding:6px 14px;border-radius:10px;background:#ecfdf5;color:#0f766e;font-weight:600;">✍ 签名</span>
            <span style="padding:6px 14px;border-radius:10px;">▯ 遮盖</span>
            <span style="padding:6px 14px;border-radius:10px;">✓ 勾选</span>
          </div>
          <div style="display:flex;align-items:center;gap:16px;">
            <span style="background:#2f63eb;color:#fff;padding:8px 22px;border-radius:10px;font-size:21px;font-weight:600;box-shadow:0 2px 8px rgba(47,99,235,0.28);">导出已填副本</span>
            <span style="padding:7px 16px;border-radius:10px;background:#fff;border:1.5px solid rgba(0,0,0,0.1);font-size:20px;">🖨</span>
          </div>
        `,
        `
          <div style="flex:1;display:flex;justify-content:center;align-items:flex-start;padding:40px 110px;overflow:hidden;">
            <div style="width:1960px;background:#fff;border-radius:6px;padding:58px 72px;box-shadow:0 2px 8px rgba(0,0,0,0.06), 0 18px 54px rgba(15,23,42,0.10);color:#0f172a;">
              <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:4px solid #0f172a;padding-bottom:24px;margin-bottom:28px;">
                <div>
                  <div style="font-size:24px;font-weight:700;">Form <span style="font-size:52px;font-weight:900;">W-9</span></div>
                  <div style="font-size:20px;color:#475569;">Department of the Treasury · Internal Revenue Service</div>
                </div>
                <div style="text-align:center;">
                  <div style="font-size:38px;font-weight:800;">Request for Taxpayer Identification Number</div>
                  <div style="font-size:22px;color:#475569;">本地填写 · 零上传 · Copy-out 输出新 PDF 副本</div>
                </div>
                <div style="font-size:20px;font-weight:600;text-align:right;">Give form to the<br>requester. Do not<br>send to the IRS.</div>
              </div>
              <div style="border:1.5px solid #cbd5e1;border-radius:10px;overflow:hidden;margin-bottom:26px;">
                <div style="padding:18px 24px;border-bottom:1.5px solid #cbd5e1;">
                  <div style="font-size:18px;color:#475569;margin-bottom:8px;"><b>1</b> Name of entity / individual</div>
                  <div style="background:#eef2ff;padding:12px 18px;border-radius:8px;font-size:26px;font-weight:600;color:#1e293b;">Alex Lee</div>
                </div>
                <div style="padding:18px 24px;border-bottom:1.5px solid #cbd5e1;">
                  <div style="font-size:18px;color:#475569;margin-bottom:8px;"><b>2</b> Business name / disregarded entity name</div>
                  <div style="background:#eef2ff;padding:12px 18px;border-radius:8px;font-size:26px;font-weight:600;color:#1e293b;">Solo Suite Studio</div>
                </div>
                <div style="padding:20px 24px;display:flex;gap:34px;font-size:22px;align-items:center;">
                  <span style="display:inline-flex;align-items:center;gap:10px;"><span style="width:28px;height:28px;border:2px solid #0f172a;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;background:#ecfdf5;color:#0f766e;">✓</span> Individual / sole proprietor</span>
                  <span style="display:inline-flex;align-items:center;gap:10px;color:#64748b;"><span style="width:28px;height:28px;border:2px solid #94a3b8;border-radius:6px;display:inline-block;"></span> C Corporation</span>
                  <span style="display:inline-flex;align-items:center;gap:10px;color:#64748b;"><span style="width:28px;height:28px;border:2px solid #94a3b8;border-radius:6px;display:inline-block;"></span> S Corporation</span>
                  <span style="display:inline-flex;align-items:center;gap:10px;color:#64748b;"><span style="width:28px;height:28px;border:2px solid #94a3b8;border-radius:6px;display:inline-block;"></span> LLC</span>
                </div>
              </div>
              <div style="border-top:4px solid #0f172a;padding-top:26px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div style="font-size:22px;font-weight:700;margin-bottom:8px;">Part II · Certification &amp; Local Vector Signature</div>
                  <div style="display:inline-flex;align-items:center;gap:28px;background:#f8fafc;border:2px dashed #0f766e;border-radius:14px;padding:18px 36px;">
                    <svg width="260" height="72" viewBox="0 0 260 72" fill="none">
                      <path d="M12 56 C32 10, 48 64, 62 32 C74 6, 86 60, 108 42 C122 30, 134 52, 154 34 C166 24, 178 48, 206 36 C224 28, 236 32, 248 26" stroke="#0f172a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    <span style="font-size:22px;color:#475569;font-variant-numeric:tabular-nums;">2026-12-29</span>
                  </div>
                </div>
                <div style="background:#ecfdf5;border:1.5px solid #a7f3d0;color:#065f46;border-radius:16px;padding:22px 30px;font-size:22px;font-weight:600;line-height:1.5;">
                  ✓ 原文件零改动<br>✓ 矢量签名可一键扁平化
                </div>
              </div>
            </div>
          </div>
        `
      )}
    `,
  },
  {
    name: 'mac-3.png',
    bg: 'linear-gradient(145deg, #0b1120 0%, #172038 52%, #1e1b4b 100%)',
    html: `
      <div style="padding:84px 120px 44px;text-align:center;">
        <div class="badge" style="background:rgba(107,149,255,0.22);color:#bfdbfe;border:1.5px solid rgba(147,197,253,0.35);font-size:26px;padding:10px 26px;margin-bottom:24px;">纯 Rust 离线引擎 · CLI + 59 个 MCP 工具</div>
        <div class="headline" style="font-size:84px;color:#f8fafc;margin-bottom:18px;">千页大文档秒开 · 智能暗色模式</div>
        <div class="subhead" style="font-size:32px;color:#cbd5e1;">流式分段加载内存恒定 · 内置 17 步扫描精修流水线与本地 BM25 跨论文检索</div>
      </div>
      ${macShell(
        2460,
        1300,
        `
          <div style="color:#9898a0;padding:12px 22px;font-size:21px;">Attention_Is_All_You_Need.pdf</div>
          <div style="color:#9898a0;padding:12px 22px;font-size:21px;">form-irs-w9.pdf</div>
          <div style="background:#1f1f22;color:#ececf0;padding:12px 26px;border-radius:14px 14px 0 0;font-size:21px;font-weight:600;border:1.5px solid rgba(255,255,255,0.11);border-bottom:none;display:flex;align-items:center;gap:12px;">
            <span>toc-pdf-spec-iso32000.pdf</span><span style="opacity:.45;">×</span>
          </div>
          <div style="color:#9898a0;padding:12px 18px;font-size:26px;">+</div>
        `,
        `
          <div style="display:flex;align-items:center;gap:20px;color:#cbd5e1;">
            <span>◧</span><span>‹</span>
            <span style="background:#1f1f22;border:1.5px solid rgba(255,255,255,0.14);border-radius:10px;padding:5px 18px;color:#f8fafc;font-variant-numeric:tabular-nums;">1</span>
            <span style="color:#9898a0;">/ 756</span><span>›</span>
            <span style="width:1.5px;height:28px;background:rgba(255,255,255,0.12);"></span>
            <span>−</span><span>100%</span><span>+</span><span>适宽</span>
          </div>
          <div style="display:flex;align-items:center;gap:16px;">
            <span style="font-size:20px;color:#93c5fd;background:rgba(107,149,255,0.15);padding:7px 16px;border-radius:999px;">CLI · 59 MCP Tools · Offline OCR</span>
            <span style="padding:7px 16px;border-radius:10px;background:#1f1f22;border:1.5px solid rgba(255,255,255,0.12);font-size:20px;color:#ececf0;">⌘K 命令面板</span>
          </div>
        `,
        `
          <div style="width:580px;background:#1f1f22;border-right:1.5px solid rgba(255,255,255,0.09);display:flex;flex-direction:column;flex-shrink:0;">
            <div style="display:flex;border-bottom:1.5px solid rgba(255,255,255,0.08);font-size:21px;font-weight:500;">
              <div style="flex:1;text-align:center;padding:18px 0;color:#6b95ff;box-shadow:inset 0 -4px 0 #6b95ff;font-weight:600;">目录</div>
              <div style="flex:1;text-align:center;padding:18px 0;color:#9898a0;">缩略图</div>
              <div style="flex:1;text-align:center;padding:18px 0;color:#9898a0;">批注</div>
            </div>
            <div style="padding:20px 24px;font-size:20px;line-height:2.1;color:#cbd5e1;font-variant-numeric:tabular-nums;">
              <div style="display:flex;justify-content:space-between;color:#fff;font-weight:600;"><span>Document management</span><span style="color:#9898a0;">1</span></div>
              <div style="display:flex;justify-content:space-between;"><span>Contents Page</span><span style="color:#9898a0;">3</span></div>
              <div style="display:flex;justify-content:space-between;"><span>1 Scope</span><span style="color:#9898a0;">9</span></div>
              <div style="display:flex;justify-content:space-between;"><span>▾ 2 Conformance</span><span style="color:#9898a0;">9</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>2.1 General</span><span>9</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>2.2 Conforming readers</span><span>9</span></div>
              <div style="display:flex;justify-content:space-between;"><span>▾ 7 Syntax</span><span style="color:#9898a0;">19</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>7.3 Objects</span><span>21</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>7.4 Filters</span><span>30</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>7.5 File Structure</span><span>46</span></div>
              <div style="display:flex;justify-content:space-between;"><span>▾ 8 Graphics</span><span style="color:#9898a0;">118</span></div>
              <div style="display:flex;justify-content:space-between;padding-left:28px;color:#94a3b8;"><span>8.4 Graphics State</span><span>129</span></div>
            </div>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:56px 96px;gap:40px;">
            <div style="width:1420px;background:#09090b;border:1.5px solid rgba(255,255,255,0.12);border-radius:10px;padding:120px 110px;box-shadow:0 24px 60px rgba(0,0,0,0.55);color:#f8fafc;">
              <div style="display:flex;justify-content:flex-end;font-size:32px;font-weight:700;color:#e2e8f0;margin-bottom:140px;">PDF 32000-1:2008</div>
              <div style="display:flex;justify-content:flex-end;font-size:28px;color:#94a3b8;text-align:right;margin-bottom:60px;">First Edition<br>2008-07-01</div>
              <div style="font-size:52px;font-weight:800;line-height:1.25;max-width:1100px;">Document management — Portable document format — Part 1: PDF 1.7</div>
            </div>
            <div style="display:flex;gap:20px;width:1420px;">
              <div style="flex:1;background:rgba(255,255,255,0.06);border:1.5px solid rgba(255,255,255,0.1);border-radius:16px;padding:22px 26px;">
                <div style="font-size:20px;color:#93c5fd;font-weight:600;margin-bottom:6px;">流式秒开</div>
                <div style="font-size:19px;color:#cbd5e1;">756 页规范 · 内存恒定</div>
              </div>
              <div style="flex:1;background:rgba(255,255,255,0.06);border:1.5px solid rgba(255,255,255,0.1);border-radius:16px;padding:22px 26px;">
                <div style="font-size:20px;color:#93c5fd;font-weight:600;margin-bottom:6px;">17 步纯 Rust 流水线</div>
                <div style="font-size:19px;color:#cbd5e1;">纠偏 · 二值化 · 脱敏 · 拼版</div>
              </div>
              <div style="flex:1;background:rgba(255,255,255,0.06);border:1.5px solid rgba(255,255,255,0.1);border-radius:16px;padding:22px 26px;">
                <div style="font-size:20px;color:#93c5fd;font-weight:600;margin-bottom:6px;">AI Agent 原生接入</div>
                <div style="font-size:19px;color:#cbd5e1;">CLI + 59 个 MCP 工具</div>
              </div>
            </div>
          </div>
        `,
        true
      )}
    `,
  },
]

function render(w, h, shot) {
  const htmlPath = path.join(TMP_DIR, `${shot.name}.html`)
  const outPath = path.join(OUT_DIR, shot.name)
  fs.writeFileSync(htmlPath, page(w, h, shot.bg, shot.html))
  execFileSync(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${w},${h}`,
    `--screenshot=${outPath}`,
    `file://${htmlPath}`,
  ], { stdio: 'ignore' })
  const kb = Math.round(fs.statSync(outPath).size / 1024)
  console.log(`✓ ${shot.name} (${w}x${h}, ${kb} KB)`)
}

const macOnly = process.argv.includes('--mac-only')
if (!macOnly) {
  for (const s of iphoneShots) render(1320, 2868, s)
  for (const s of ipadShots) render(2064, 2752, s)
}
for (const s of macShots) render(2880, 1800, s)
fs.rmSync(TMP_DIR, { recursive: true, force: true })
console.log('All App Store screenshots generated!')
