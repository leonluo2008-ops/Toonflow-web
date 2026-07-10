import axios from "@/utils/axios";
import projectStore from "@/stores/project";
import settingStore from "@/stores/setting";
import { useChat } from "@/utils/useChat";

interface PlanData {
  storySkeleton: string;
  adaptationStrategy: string;
  script: { id?: number; name: string; content: string }[];
}

// 工作流阶段枚举（与 story_creator_decision.md 项目状态枚举一一对应）
export const STAGE_STEPS = [
  "构思中",
  "立意共创中",
  "框架共创中",
  "L1 已定",
  "L0 已定",
  "全系列 L2 已定",
  "当前季 L3 已定",
  "架构审计中",
  "正文创作中",
  "单章审计中",
  "单章修订中",
  "当前季已完稿",
  "全季一致性审计中",
  "全季总修中",
  "完成",
] as const;

export type StageStep = (typeof STAGE_STEPS)[number];

function getStageIndex(stage: string): number {
  const idx = STAGE_STEPS.indexOf(stage as StageStep);
  return idx >= 0 ? idx : 0;
}

function makeScriptAgentStore(projectId: string) {
  return defineStore(`scriptAgent-${projectId}`, () => {
    const planData = ref<PlanData>({
      storySkeleton: "",
      adaptationStrategy: "",
      script: [],
    });

    const projectStage = ref("");
    const stageIndex = computed(() => getStageIndex(projectStage.value));

    const { connected, messages, chat, stopGenerate, socket, status, disconnect, connect } = useChat({
      url: `${settingStore().baseUrl}/socket/scriptAgent`,
      auth: () => ({
        isolationKey: `${projectId}:scriptAgent`,
        projectId: projectId,
      }),
      manageLifecycle: false,
      xmlTags: [
        { tag: "storySkeleton", keepInMessage: false },
        { tag: "adaptationStrategy", keepInMessage: false },
        { tag: "scriptItem", keepInMessage: false },
        { tag: "currentStage", keepInMessage: false },
      ],
      onXmlTag: (data) => {
        const { tag, value, children, status, attrs } = data;
        if (tag === "storySkeleton") {
          planData.value.storySkeleton = value;
        } else if (tag === "adaptationStrategy") {
          planData.value.adaptationStrategy = value;
        } else if (tag === "scriptItem") {
          const name = attrs.name ?? "";
          const content = value;
          if (name) {
            const existingIndex = planData.value.script.findIndex((s) => s.name === name);
            if (existingIndex !== -1) {
              planData.value.script[existingIndex].content = content;
            } else {
              planData.value.script.push({ name, content });
            }
          }
        } else if (tag === "currentStage") {
          const stage = value?.trim();
          const summary = attrs.summary ?? "";
          if (stage) {
            axios.post("/scriptAgent/updateStage", { projectId, stage, summary }).catch(() => {});
          }
        }
        if (status === "complete") {
          setPlanData();
        }
      },
      autoConnect: false,
    });

    watch(
      socket,
      (s) => {
        if (s) {
          s.on("getPlanData", (_, callback) => {
            callback(planData.value);
          });
          s.on("stageUpdate", (data: { stage: string }) => {
            projectStage.value = data.stage;
          });
        }
      },
      { immediate: true },
    );

    async function setPlanData() {
      await axios.post("/scriptAgent/setPlanData", { projectId: projectId, agentType: "scriptAgent", data: planData.value });
    }

    const thinkLevel = ref(0);

    function updateThinkConfig(value: number) {
      thinkLevel.value = value;
      if (socket.value) {
        socket.value.emit("updateThinkConfig", { think: value > 0, thinlLevel: value });
      }
    }

    return { connected, messages, chat, stopGenerate, socket, status, planData, setPlanData, connect, disconnect, thinkLevel, updateThinkConfig, projectStage, stageIndex };
  });
}

const storeMap = new Map<string, ReturnType<typeof makeScriptAgentStore>>();

function createScriptAgentStore(projectId: string) {
  if (!storeMap.has(projectId)) {
    storeMap.set(projectId, makeScriptAgentStore(projectId));
  }
  return storeMap.get(projectId)!;
}

export default function useScriptAgentStore() {
  const id = projectStore().project?.id;
  if (!id) throw new Error("No project selected");
  return createScriptAgentStore(id)();
}
