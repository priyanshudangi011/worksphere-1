import type { Prisma } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import type {
  AddProjectMemberInput,
  CreateMilestoneInput,
  CreateProjectInput,
  ProjectQuery,
  UpdateMilestoneInput,
  UpdateProjectInput
} from "./project.schemas.js";
import { projectRepository } from "./project.repository.js";

export const projectService = {
  create(
    organizationId: string,
    userId: string,
    input: CreateProjectInput,
    transaction?: Prisma.TransactionClient
  ) {
    return projectRepository.create(organizationId, userId, input, transaction);
  },

  list(organizationId: string, userId: string, isTeamMember: boolean, query?: ProjectQuery) {
    return projectRepository.list(organizationId, userId, isTeamMember, query);
  },

  listMembers(organizationId: string, projectId: string) {
    return projectRepository.listMembers(organizationId, projectId);
  },

  async get(organizationId: string, projectId: string) {
    const project = await projectRepository.findById(organizationId, projectId);
    if (!project) {
      throw new AppError("Project not found.", 404);
    }
    return project;
  },

  async update(
    organizationId: string,
    projectId: string,
    input: UpdateProjectInput,
    transaction?: Prisma.TransactionClient
  ) {
    const project = await projectRepository.update(organizationId, projectId, input, transaction);
    if (!project) {
      throw new AppError("Project not found.", 404);
    }
    return project;
  },

  async delete(
    organizationId: string,
    projectId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await projectRepository.delete(organizationId, projectId, transaction);
    if (!deleted) {
      throw new AppError("Project not found.", 404);
    }
  },

  addMember(
    organizationId: string,
    projectId: string,
    input: AddProjectMemberInput,
    transaction?: Prisma.TransactionClient
  ) {
    return projectRepository.addMember(organizationId, projectId, input, transaction);
  },

  async removeMember(
    organizationId: string,
    projectId: string,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const removed = await projectRepository.removeMember(organizationId, projectId, userId, transaction);
    if (!removed) {
      throw new AppError("Project member not found.", 404);
    }
  },

  listMilestones(organizationId: string, projectId: string) {
    return projectRepository.listMilestones(organizationId, projectId);
  },

  createMilestone(
    organizationId: string,
    projectId: string,
    input: CreateMilestoneInput,
    transaction?: Prisma.TransactionClient
  ) {
    return projectRepository.createMilestone(organizationId, projectId, input, transaction);
  },

  async updateMilestone(
    organizationId: string,
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
    transaction?: Prisma.TransactionClient
  ) {
    const milestone = await projectRepository.updateMilestone(
      organizationId,
      projectId,
      milestoneId,
      input,
      transaction
    );
    if (!milestone) {
      throw new AppError("Milestone not found.", 404);
    }
    return milestone;
  },

  async deleteMilestone(
    organizationId: string,
    projectId: string,
    milestoneId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await projectRepository.deleteMilestone(
      organizationId,
      projectId,
      milestoneId,
      transaction
    );
    if (!deleted) {
      throw new AppError("Milestone not found.", 404);
    }
  }
};
