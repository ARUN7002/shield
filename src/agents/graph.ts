import { END, START, StateGraph } from "@langchain/langgraph";
import { damageAssessmentNode } from "@/agents/damage-agent";
import { uavVisionNode } from "@/agents/drone-agent";
import { riskAndResponseNode } from "@/agents/response-agent";
import {
  dataCollectionNode,
  satelliteAnalysisNode,
} from "@/agents/satellite-agent";
import { geospatialIntelligenceNode } from "@/agents/spatial-agent";
import { DisasterWorkflowState } from "@/agents/state";
import { repository } from "@/lib/database/repository";

export function buildDisasterAssessmentGraph() {
  const graph = new StateGraph(DisasterWorkflowState)
    .addNode("data_collection", dataCollectionNode)
    .addNode("satellite_analysis", satelliteAnalysisNode)
    .addNode("uav_vision", uavVisionNode)
    .addNode("damage_assessment", damageAssessmentNode)
    .addNode("geospatial_intelligence", geospatialIntelligenceNode)
    .addNode("risk_and_response_review", riskAndResponseNode)
    .addEdge(START, "data_collection")
    .addEdge("data_collection", "satellite_analysis")
    .addEdge("satellite_analysis", "uav_vision")
    .addEdge("uav_vision", "damage_assessment")
    .addEdge("damage_assessment", "geospatial_intelligence")
    .addEdge("geospatial_intelligence", "risk_and_response_review")
    .addEdge("risk_and_response_review", END);

  return graph.compile();
}

export async function runDisasterAssessmentWorkflow(params: {
  eventId: string;
  districtFilter?: string;
  useDemoSample?: boolean;
}) {
  const start = Date.now();
  const app = buildDisasterAssessmentGraph();

  const finalState = await app.invoke({
    eventId: params.eventId,
    districtFilter: params.districtFilter ?? "All",
    useDemoSample: params.useDemoSample ?? true,
  });

  await repository.recordModelExecution({
    id: crypto.randomUUID(),
    eventId: params.eventId,
    modelType: "agent_workflow",
    adapterName: "LangGraph-TNDIN-8Node-Pipeline",
    executionStatus: "success",
    executionTimeMs: Date.now() - start,
    executedAt: new Date().toISOString(),
  });

  return finalState;
}
