# 商店设施详情弹窗与防误购交互改造报告（v1.1）

## 改动文件
- `src/core/shop.ts`
- `src/core/engine.ts`
- `src/data/facilities.ts`
- `src/render/renderer.ts`
- `src/ui/ui-controller.ts`
- `src/main.ts`
- `tests/shop-merge.test.ts`
- `tests/shop-modal.test.ts`（新增）

未改动 `public/assets/`、战斗公式、30 波数值、DPR 缩放矩阵、`CAM_KITCHEN_Y = 640`、`COUNTER_DEFENSE_Y=740`、`CAM_COMBAT_Y=0`、`ACTION_BAR_Y/H`。未向 `src/core/` 引入弹窗 UI 状态或 DOM/Canvas。未提交 git，未开 PR。

## 关键实现
1. `canDirectMerge` 改为仅 `countOwned(..., 1) >= 2`，修复 `0×1★ + 2×2★` 满格误判。
2. 新增 `previewShopBuy` / `Engine.previewBuySlot`；`buyShopSlot` 先预检；`Engine.buySlot` 外层拦截非 build，并透传 `this.phase`。
3. 点击商店卡打开 Canvas 弹窗，不再直接购买；锁角标 / 右键 / Shift 仍直接锁定。
4. `pointerdown → pointerup` 用 `modalPointerLock` 消费同一次抬手，关闭/购买/开窗后不穿透落子或重开。
5. 底部信息条右侧 `详情` 按钮 56×28，与 `selectedDetailBtnRect()` 共享；左侧文案扣除详情按钮及 portal in/out 占用后截断。
6. 21 种 `FACILITY_DETAILS`；聚光灯 3★ 按实机双向各照 3 格书写。

## 自动化
- `npx tsc --noEmit`：exit 0
- `npm test`：8 files, 42 tests, all passed
- `npm run build`：exit 0，`dist/assets/index-BrRLDfyf.js` 129.65 kB

## 高 DPR 实机
- Chrome DevTools 实测 `devicePixelRatio ≈ 1.35`，canvas backing `729×1296`。
- 点商店卡弹出详情且不扣币；中文无溢出；锁定保持弹窗；购买 splitter 25→7 金并落位关窗；遮罩取消不误购；金币不足时购买置灰且提示还差 1 金；选中包子铺后详情按钮可见，只读弹窗高亮 1★ 并显示拆除全额退 8 金。
- 控制台仅有既有 `favicon.ico` 404，无玩法报错。

截图：
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-open-dpr135.png`
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-lock-dpr135.png`
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-buy-dpr135.png`
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-mask-cancel-dpr135.png`
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-detail-btn-dpr135.png`
- `C:/Users/SolaryZ/AppData/Roaming/orca/chat-scratch/bb04f2d2b88baf3e6e28c74306e3bd0f/shop-modal-placed-detail-dpr135.png`

说明：ego-browser 落盘截图时页面 DPR 为约 1.215；随后在 Chrome 以 DPR 1.35 复验同一流程，画面与交互一致。
