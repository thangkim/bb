import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { TasksApiStore } from "../api";
import {
  autoTrackInstructions,
  candidateProjects,
  hasOpenProvisional,
  isTrackableThread,
  markProvisionalOffered,
  projectTrackInstructions,
  shouldAutoTrack,
  titleExamples,
  TRACK_THREAD_TOOL,
} from "../auto-track";
import {
  briefInstructions,
  linkedProjects,
  TOMATO_SKILL,
  READ_BRIEF_TOOL,
  UPDATE_BRIEF_TOOL,
} from "../brief";

export function registerAgentConfiguration(
  bb: BbPluginApi,
  store: TasksApiStore,
  autoTrackEnabled: () => boolean,
): void {
  bb.agents.configure((context) => {
    const provisional = hasOpenProvisional(store, context.thread.id);
    const brief = provisional
      ? null
      : briefInstructions(linkedProjects(store, context.thread.id));
    if (brief !== null) {
      const projects = linkedProjects(store, context.thread.id);
      const track = autoTrackEnabled() && isTrackableThread(store, context);
      return {
        tools: track
          ? [READ_BRIEF_TOOL, UPDATE_BRIEF_TOOL, TRACK_THREAD_TOOL]
          : [READ_BRIEF_TOOL, UPDATE_BRIEF_TOOL],
        skills: [TOMATO_SKILL],
        instructions: track
          ? `${brief}\n\n${projectTrackInstructions(projects, titleExamples(store))}`
          : brief,
      };
    }
    if (autoTrackEnabled() && shouldAutoTrack(store, context)) {
      const instructions = autoTrackInstructions(
        candidateProjects(store, context.project.id),
        titleExamples(store),
      );
      if (instructions !== null) {
        markProvisionalOffered(context.thread.id);
        return {
          tools: [TRACK_THREAD_TOOL],
          skills: [TOMATO_SKILL],
          instructions,
        };
      }
    }
    return { tools: [], skills: [TOMATO_SKILL] };
  });
}
