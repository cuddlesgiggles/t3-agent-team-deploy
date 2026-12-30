// T3 Code 分级模型工作流：复杂/规划用最强模型，执行用中等模型，简单收尾用低消耗/免费模型。
//
// 启动方式（在 T3 服务运行时，project 填「主控机」上的项目路径）：
//   t3 workflow start tiered-delivery --key <唯一key> --input "{\"project\":\"D:\\\\your-project\",\"task\":\"要实现的需求\"}"
// 可选覆盖模型（"instanceId/model" 字符串）：
//   planModel / executeModel / reviewModel / summaryModel
//
// 默认分级（与本机 2026-12 实测可用模型一致；缺省场景请用 t3-model-tier.mjs workflow 启动，
// 它会把按「降级链」解析出的本机可用模型填进 planModel/executeModel/reviewModel/summaryModel）：
//   S 档 最强规划最优先 kimi-k3.1：teleagent / kimi-k3.1-pro-a（备选 zcode/autoclaw-cn/zai_glm-5.4 → zcode/group/kimik3 → zcode/doubao/deepseek-v4-1-flash → deveco/DeepSeek-V4.1-Flash-1214）
//   M 档 中等：teleagent / chat-pro
//   L 档 低耗：teleagent / chat-nano
// 说明：claudeAgent 已退出队伍（无 opus 第三方中转）；magpie 网关模型只在 zcode 内考虑。

const TIERS = {
  S: { instanceId: "teleagent", model: "kimi-k3.1-pro-a" },
  M: { instanceId: "teleagent", model: "chat-pro" },
  L: { instanceId: "teleagent", model: "chat-nano" },
};

const parseModel = (value, fallback) => {
  if (!value || typeof value !== "string") return fallback;
  const idx = value.indexOf("/");
  if (idx <= 0 || idx === value.length - 1) return fallback;
  return { instanceId: value.slice(0, idx), model: value.slice(idx + 1) };
};

export default T3.workflow(
  "tiered-delivery",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      task: Schema.String,
      planModel: Schema.optional(Schema.String),
      executeModel: Schema.optional(Schema.String),
      reviewModel: Schema.optional(Schema.String),
      summaryModel: Schema.optional(Schema.String),
    }),
  },
  (input, ctx) =>
    Effect.gen(function* () {
      const planModel = parseModel(input.planModel, TIERS.S);
      const executeModel = parseModel(input.executeModel, TIERS.M);
      const reviewModel = parseModel(input.reviewModel, TIERS.S);
      const summaryModel = parseModel(input.summaryModel, TIERS.L);

      // 1) 规划（S 档最强模型）：把需求拆成可执行计划，明确验收标准。
      const plan = yield* T3.agent("plan", {
        brief: [
          "你是本次任务的架构规划专家。请只做规划与设计，不要直接改代码。",
          "",
          "## 用户需求",
          input.task,
          "",
          "## 输出要求（中文，Markdown）",
          "1. 目标与范围（含明确的非目标）",
          "2. 现状核查：需要先读哪些文件/目录，关键结论",
          "3. 分步实施计划：每步改什么文件、为什么、预期结果",
          "4. 风险与回滚方案",
          "5. 验收标准（可验证的检查项/命令）",
          "",
          "计划要具体到文件与函数级别，便于中等强度模型直接照做。",
        ].join("\n"),
        model: planModel,
        project: input.project,
        title: "tiered-delivery: 规划 (S)",
      });

      // 2) 执行（M 档中等模型）：严格按计划落地实现。
      const execute = yield* T3.agent("execute", {
        brief: [
          "你是执行工程师。请严格按照下面的规划完成实现，不要擅自扩大范围。",
          "",
          "## 原始需求",
          input.task,
          "",
          "## 规划（来自规划专家）",
          plan.value,
          "",
          "## 执行要求",
          "- 按规划逐步修改代码/文件，完成后自测（构建、类型检查或相关测试）。",
          "- 若规划与现实冲突，做最小必要调整并在汇报中说明原因。",
          "- 最后输出：改动文件清单、关键改动说明、验证结果、遗留问题。",
        ].join("\n"),
        model: executeModel,
        project: input.project,
        title: "tiered-delivery: 执行 (M)",
      });

      // 3) 复核（S 档最强模型）：检查执行结果是否满足计划与验收标准。
      const review = yield* T3.agent("review", {
        brief: [
          "你是严格的代码审查与验收专家。请复核执行结果是否真正满足需求与规划，不要重写全部实现。",
          "",
          "## 原始需求",
          input.task,
          "",
          "## 规划",
          plan.value,
          "",
          "## 执行汇报",
          execute.value,
          "",
          "## 复核要求",
          "1. 逐条对照规划与验收标准给出通过/不通过结论。",
          "2. 指出真实缺陷、遗漏或风险（附文件与行号）；没有就明确说没有。",
          "3. 如发现必须修复的问题，直接做最小修复并重新验证；否则不要改动。",
          "4. 输出：结论（通过/需修复）、问题清单、已做的修复、验证结果。",
        ].join("\n"),
        model: reviewModel,
        project: input.project,
        title: "tiered-delivery: 复核 (S)",
      });

      // 4) 收尾摘要（L 档低消耗模型）：给用户一份简短交付说明。
      const summary = yield* T3.agent("summary", {
        brief: [
          "请用简洁中文输出本次交付的最终摘要，面向用户，不超过 12 行。",
          "",
          "## 需求",
          input.task,
          "",
          "## 执行汇报",
          execute.value,
          "",
          "## 复核结论",
          review.value,
          "",
          "格式：完成情况 / 改动文件 / 验证结果 / 注意事项。只基于上面内容，不要编造。",
        ].join("\n"),
        model: summaryModel,
        project: input.project,
        title: "tiered-delivery: 摘要 (L)",
      });

      return summary.value;
    }),
);
