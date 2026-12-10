import { Router } from "express";

export const openApiRouter = Router();
const sessionSecurity = [{ cookieAuth: [] }, { bearerAuth: [] }];

const featurePaths: Record<string, Record<string, string>> = {
  "/api/v1/invitations/accept": { post: "Accept an organization invitation" },
  "/api/v1/notifications": { get: "List the caller's notifications" },
  "/api/v1/notifications/{notificationId}/read": { patch: "Mark a notification as read" },
  "/api/v1/notifications/{notificationId}/unread": { patch: "Mark a notification as unread" },
  "/api/v1/organizations/{organizationId}/members": {
    get: "List organization members"
  },
  "/api/v1/organizations/{organizationId}/members/{userId}": {
    delete: "Remove an organization member"
  },
  "/api/v1/organizations/{organizationId}/teams": {
    get: "List organization teams",
    post: "Create an organization team"
  },
  "/api/v1/organizations/{organizationId}/teams/{teamId}": {
    patch: "Update a team",
    delete: "Delete a team"
  },
  "/api/v1/organizations/{organizationId}/teams/{teamId}/members": {
    put: "Add a team member"
  },
  "/api/v1/organizations/{organizationId}/teams/{teamId}/members/{userId}": {
    delete: "Remove a team member"
  },
  "/api/v1/organizations/{organizationId}/invitations": {
    get: "List organization invitations",
    post: "Create an organization invitation"
  },
  "/api/v1/organizations/{organizationId}/invitations/{invitationId}": {
    delete: "Revoke an invitation"
  },
  "/api/v1/organizations/{organizationId}/projects": {
    get: "List organization projects",
    post: "Create a project"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}": {
    get: "Get a project",
    patch: "Update a project",
    delete: "Delete a project"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/members": {
    get: "List project members for project managers",
    put: "Add a project member"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/members/{userId}": {
    delete: "Remove a project member"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/milestones": {
    get: "List project milestones",
    post: "Create a project milestone"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/milestones/{milestoneId}": {
    patch: "Update a milestone",
    delete: "Delete a milestone"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks": {
    get: "List project tasks",
    post: "Create a project task"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}": {
    get: "Get a task",
    patch: "Update a task",
    delete: "Delete a task"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/status": {
    patch: "Update task status"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/comments": {
    get: "List task comments",
    post: "Add a task comment"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/attachments": {
    get: "List task attachment metadata"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/attachments/metadata": {
    post: "Save attachment metadata"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/attachments/{attachmentId}": {
    delete: "Delete attachment metadata"
  },
  "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/attachments/{attachmentId}/content": {
    get: "Download task attachment content",
    put: "Upload task attachment content"
  },
  "/api/v1/organizations/{organizationId}/audit-logs": { get: "List organization audit logs" },
  "/api/v1/organizations/{organizationId}/analytics/summary": { get: "Get organization analytics summary" },
  "/api/v1/organizations/{organizationId}/workflows": {
    get: "List organization workflows",
    post: "Create a workflow"
  },
  "/api/v1/organizations/{organizationId}/workflows/{workflowId}": {
    patch: "Update a workflow",
    delete: "Delete a workflow"
  },
  "/api/v1/organizations/{organizationId}/workflows/{workflowId}/executions": {
    get: "List workflow executions"
  }
};

const documentedFeaturePaths = Object.fromEntries(
  Object.entries(featurePaths).map(([path, methods]) => [
    path,
    {
      parameters: path
        .split("/")
        .filter((segment) => segment.startsWith("{") && segment.endsWith("}"))
        .map((segment) => ({
          name: segment.slice(1, -1),
          in: "path",
          required: true,
          schema: { type: "string" }
        })),
      ...Object.fromEntries(
        Object.entries(methods).map(([method, summary]) => [
          method,
          {
            summary,
            security: sessionSecurity,
            responses: {
              "200": { description: "Request completed successfully." },
              "400": { description: "Request validation failed." },
              "401": { description: "Authentication is missing or invalid." },
              "403": { description: "The caller lacks the required role." },
              "404": { description: "The resource does not exist or is outside the caller's tenant access." }
            }
          }
        ])
      )
    }
  ])
);

openApiRouter.get("/", (_request, response) => {
  response.status(200).json({
    openapi: "3.1.0",
    info: {
      title: "WorkSphere API",
      version: "0.1.0",
      description: "Authenticated, tenant-scoped WorkSphere endpoints."
    },
    servers: [{ url: "http://localhost:4000" }],
    paths: {
      ...documentedFeaturePaths,
      "/api/v1/health": {
        get: {
          summary: "Check API health",
          responses: {
            "200": { description: "The API is healthy." }
          }
        }
      },
      "/api/v1/admin/jobs": {
        get: {
          summary: "Get background job queue counts",
          description: "Platform administrators can inspect waiting, active, completed, failed, and delayed job counts.",
          security: sessionSecurity,
          responses: {
            "200": { description: "Queue and durable outbox counts." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." }
          }
        }
      },
      "/api/v1/admin/summary": {
        get: {
          summary: "Get platform-wide record counts",
          security: sessionSecurity,
          responses: {
            "200": { description: "User, organization, project, and task counts." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." }
          }
        }
      },
      "/api/v1/admin/organizations": {
        get: {
          summary: "List organizations for platform administration",
          security: sessionSecurity,
          responses: {
            "200": { description: "Paginated organization metadata and counts." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." }
          }
        }
      },
      "/api/v1/admin/users": {
        get: {
          summary: "List users for platform administration",
          security: sessionSecurity,
          responses: {
            "200": { description: "Paginated safe user metadata." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." }
          }
        }
      },
      "/api/v1/admin/jobs/outbox/failed": {
        get: {
          summary: "List failed outbox events",
          security: sessionSecurity,
          responses: {
            "200": { description: "Failed outbox events available for retry." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." }
          }
        }
      },
      "/api/v1/admin/jobs/outbox/{eventId}/retry": {
        post: {
          summary: "Retry a failed outbox event",
          security: sessionSecurity,
          parameters: [{
            name: "eventId",
            in: "path",
            required: true,
            schema: { type: "string" }
          }],
          responses: {
            "202": { description: "Event queued for retry." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Platform administrator permission is required." },
            "404": { description: "A failed event with this ID was not found." }
          }
        }
      },
      "/api/v1/auth/register": {
        post: {
          summary: "Register a user",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "email", "password"],
                  properties: {
                    name: { type: "string", maxLength: 120 },
                    email: { type: "string", format: "email" },
                    password: { type: "string", minLength: 12, maxLength: 128, description: "At most 72 UTF-8 bytes." }
                  }
                }
              }
            }
          },
          responses: {
            "201": { description: "User created; returns a safe user profile and sets an HttpOnly session cookie." },
            "400": { description: "Request validation failed." },
            "409": { description: "Email is already registered." }
          }
        }
      },
      "/api/v1/auth/login": {
        post: {
          summary: "Log in",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["email", "password"],
                  properties: {
                    email: { type: "string", format: "email" },
                    password: { type: "string", maxLength: 128 }
                  }
                }
              }
            }
          },
          responses: {
            "200": { description: "Returns a safe user profile and sets an HttpOnly session cookie." },
            "400": { description: "Request validation failed." },
            "401": { description: "Credentials are invalid." }
          }
        }
      },
      "/api/v1/auth/me": {
        get: {
          summary: "Get the authenticated user",
          security: sessionSecurity,
          responses: {
            "200": { description: "Returns the authenticated user's safe profile." },
            "401": { description: "Authentication is missing or invalid." }
          }
        }
      },
      "/api/v1/auth/logout": {
        post: {
          summary: "End the current session",
          security: sessionSecurity,
          responses: {
            "204": { description: "The session cookie was cleared." },
            "401": { description: "Authentication is missing or invalid." }
          }
        }
      },
      "/api/v1/organizations": {
        get: {
          summary: "List organizations the authenticated user belongs to",
          security: sessionSecurity,
          responses: {
            "200": { description: "Returns only the current user's organizations." },
            "401": { description: "Authentication is missing or invalid." }
          }
        },
        post: {
          summary: "Create an organization",
          description: "The authenticated user becomes the organization owner atomically.",
          security: sessionSecurity,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: false,
                  required: ["name"],
                  properties: {
                    name: { type: "string", minLength: 2, maxLength: 100 }
                  }
                }
              }
            }
          },
          responses: {
            "201": { description: "Organization created with the caller as owner." },
            "400": { description: "Request validation failed." },
            "401": { description: "Authentication is missing or invalid." },
            "409": { description: "A conflicting record already exists." }
          }
        }
      },
      "/api/v1/organizations/{organizationId}": {
        parameters: [{
          name: "organizationId",
          in: "path",
          required: true,
          schema: { type: "string" }
        }],
        get: {
          summary: "Get an organization",
          description: "Membership is required; non-member organizations are returned as not found.",
          security: sessionSecurity,
          responses: {
            "200": { description: "Returns the organization safe profile." },
            "401": { description: "Authentication is missing or invalid." },
            "404": { description: "Organization does not exist or is outside the caller's tenant access." }
          }
        },
        patch: {
          summary: "Rename an organization",
          description: "Only an organization owner can rename it. Slug is immutable.",
          security: sessionSecurity,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: false,
                  required: ["name"],
                  properties: {
                    name: { type: "string", minLength: 2, maxLength: 100 }
                  }
                }
              }
            }
          },
          responses: {
            "200": { description: "Returns the renamed organization." },
            "400": { description: "Request validation failed." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "The caller is not an organization owner." },
            "404": { description: "Organization does not exist or is outside the caller's tenant access." }
          }
        },
        delete: {
          summary: "Delete an organization",
          description: "Only an organization owner can delete it. Related records are removed by database cascade.",
          security: sessionSecurity,
          responses: {
            "204": { description: "Organization and its related records were deleted." },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "The caller is not an organization owner." },
            "404": { description: "Organization does not exist or is outside the caller's tenant access." }
          }
        }
      }
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        cookieAuth: { type: "apiKey", in: "cookie", name: "worksphere_access" }
      }
    }
  });
});
