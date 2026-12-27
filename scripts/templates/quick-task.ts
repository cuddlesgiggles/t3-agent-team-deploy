// T3 Code 轻量工作流：简单问题 / 小改动，直接用低消耗或免费模型（L 档）。
//
// 启动方式（project 填「主控机」上的项目路径）：
//   t3 workflow start quick-task --key <唯一key> --input "{\"project\":\"D:\\\\your-project\",\"task\":\"你的简单问题\"}"
// 可选覆盖模型：model = "instanceId/model"（例如 "teleagent/chat-pro"、"workbuddyai/hy4flash-free"）。
// 缺省场景请用 t3-model-tier.mjs workflow quick-task 启动：会自动带入 L 档降级链在本机解析出的可用模型。

const DEFAULT_L = { instanceId: "doubao", model: "seed-lite-7b" };

const parseModel = (value, fallback) => {
  if (!value || typeof value !== "string") return fallback;
  const idx = value.indexOf("/");
  if (idx <= 0 || idx === value.length - 1) return fallback;
  return { instanceId: value.slice(0, idx), model: value.slice(idx + 1) };
};

export default T3.workflow(
  "quick-task",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      task: Schema.String,
      model: Schema.optional(Schema.String),
    }),
  },
  (input, ctx) =>
    Effect.gen(function* () {
      const model = parseModel(input.model, DEFAULT_L);
      const answer = yield* T3.agent("answer", {
        brief: [
          "这是一个简单任务，请直接、简洁地完成，不要过度设计。",
          "",
          "## 任务",
          input.task,
          "",
          "## 要求",
          "- 需要查文件/改文件时直接动手，完成后简要说明改动。",
          "- 回答控制在 15 行以内，除非任务本身需要更多内容。",
        ].join("\n"),
        model: model,
        project: input.project,
        title: "quick-task: 简单任务 (L)",
      });
      return answer.value;
    }),
);
