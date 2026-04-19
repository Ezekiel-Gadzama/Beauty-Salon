import { prisma } from "../../lib/prisma.js";

/**
 * Stub training/registry surface — real TensorFlow jobs should run offline.
 */
export class MLTrainingPipelineService {
  async listRegistry() {
    return prisma.mLModelRegistry.findMany({
      orderBy: [{ name: "asc" }, { version: "desc" }],
      take: 50,
    });
  }

  async enqueueStubJob(modelName: string) {
    return prisma.mLTrainingJob.create({
      data: { modelName, status: "PENDING" },
    });
  }
}
