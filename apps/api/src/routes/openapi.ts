import { Router } from "express";

export const openApiRouter = Router();
const sessionSecurity = [{ cookieAuth: [] }, { bearerAuth: [] }];
const taskPath = "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}";
const taskStatusPath = `${taskPath}/status`;
const analyticsSummaryPath = "/api/v1/organizations/{organizationId}/analytics/summary";
const analyticsCount = { type: "integer", minimum: 0 };
const analyticsCycleTime = {
  type: ["number", "null"],
  minimum: 0,
  description: "Mean hours from creation to evidenced completion. Null when no completion timestamps are available."
};
const workloadProperties = {
  assignee_id: { type: ["string", "null"], description: "Current assignee ID. Null represents unassigned tasks." },
  task_count: analyticsCount,
  open_task_count: analyticsCount,
  completed_task_count: analyticsCount,
  overdue_task_count: analyticsCount,
  completed_with_cycle_time: analyticsCount,
  average_cycle_time_hours: analyticsCycleTime
};
const summaryProperties = {
  project_count: analyticsCount,
  active_project_count: analyticsCount,
  task_count: analyticsCount,
  completed_task_count: analyticsCount,
  overdue_task_count: analyticsCount,
  task_completion_rate: { type: "number", minimum: 0, maximum: 100 },
  completed_with_cycle_time: analyticsCount,
  average_cycle_time_hours: analyticsCycleTime,
  workload_by_assignee: {
    type: "array",
    items: { type: "object", required: Object.keys(workloadProperties), properties: workloadProperties }
  }
};
const taskStatuses = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"];
const taskVersion = {
  type: "integer",
  minimum: 1,
  maximum: 2147483647,
  description: "The task version returned by the most recent read or mutation."
};

function probeResponse(description: string, status: "ok" | "ready" | "unavailable") {
  return {
    description,
    content: { "application/json": {
      schema: {
        type: "object",
        required: ["status", "service"],
        additionalProperties: false,
        properties: {
          status: { type: "string", enum: [status] },
          service: { type: "string", enum: ["worksphere-api"] }
        }
      },
      example: { status, service: "worksphere-api" }
    } }
  };
}

function taskUpdateRequestBody(statusOnly: boolean) {
  return {
    required: true,
    content: {
      "application/json": {
        example: statusOnly ? { version: 1, status: "DONE" } : { version: 1, title: "Review release checklist" },
        schema: {
          type: "object",
          additionalProperties: false,
          required: statusOnly ? ["version", "status"] : ["version"],
          minProperties: 2,
          properties: {
            version: taskVersion,
            status: { type: "string", enum: taskStatuses },
            ...(statusOnly ? {} : {
              title: { type: "string", minLength: 2, maxLength: 200 },
              description: { type: ["string", "null"], maxLength: 10000 },
              priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
              assigneeId: { type: ["string", "null"], minLength: 1, maxLength: 128 },
              parentId: { type: ["string", "null"], minLength: 1, maxLength: 128 },
              dueAt: { type: ["string", "null"], format: "date-time" }
            })
          }
        }
      }
    }
  };
}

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
  "/api/v1/organizations/{organizationId}/invitations/{invitationId}/resend": {
    post: "Resend a pending invitation"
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
  [taskPath]: {
    get: "Get a task",
    patch: "Update a task",
    delete: "Delete a task"
  },
  [taskStatusPath]: {
    patch: "Update task status"
  },
  [`${taskPath}/parent-candidates`]: { get: "List eligible parent tasks for an authorized editor" },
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
  "/api/v1/organizations/{organizationId}/analytics/project-progress": { get: "Get tenant-scoped task counts by project and status" },
  "/api/v1/organizations/{organizationId}/analytics/task-trends": { get: "Get daily audited task activity counts" },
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
        Object.entries(methods).map(([method, summary]) => {
          const isTaskUpdate = method === "patch" && (path === taskPath || path === taskStatusPath);
          return [
            method,
            {
              summary,
              security: sessionSecurity,
              ...(path === analyticsSummaryPath ? {
                description: "Uses organization-scoped projects and tasks. Team members see only projects they belong to and tasks assigned to or created by them."
              } : {}),
              ...(isTaskUpdate ? { requestBody: taskUpdateRequestBody(path === taskStatusPath) } : {}),
              responses: {
                "200": path === analyticsSummaryPath ? {
                  description: "Delivery, workload, and cycle-time metrics.",
                  content: { "application/json": { schema: {
                    type: "object", required: ["summary"], properties: {
                      summary: { type: "object", required: Object.keys(summaryProperties), properties: summaryProperties }
                    }
                  } } }
                } : { description: isTaskUpdate ? "Updated task, including its new version." : "Request completed successfully." },
                "400": { description: "Request validation failed." },
                "401": { description: "Authentication is missing or invalid." },
                "403": { description: "The caller lacks the required role." },
                "404": { description: "The resource does not exist or is outside the caller's tenant access." },
                ...(path === analyticsSummaryPath ? {
                  "413": { description: "The visible project or task count exceeds the analytics limits." },
                  "502": { description: "Analytics request failed or returned an invalid response." },
                  "503": { description: "Analytics service is unavailable." }
                } : {}),
                ...(isTaskUpdate ? { "409": { description: "Stale task version. Reload the task and reconcile changes before retrying." } } : {})
              }
            }
          ];
        })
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
      "/api/v1/organizations/{organizationId}/events": {
        parameters: [{ name: "organizationId", in: "path", required: true, schema: { type: "string" } }],
        get: {
          summary: "Subscribe to workspace changes",
          security: sessionSecurity,
          responses: {
            "200": {
              description: "Server-sent workspace-changed events with project and task refresh flags.",
              content: { "text/event-stream": { schema: { type: "string" } } }
            },
            "401": { description: "Authentication is missing or invalid." },
            "404": { description: "Organization is not visible to the caller." },
            "429": { description: "Live-connection limit reached." }
          }
        }
      },
      "/api/v1/organizations/{organizationId}/analytics/summary/jobs": {
        parameters: [{ name: "organizationId", in: "path", required: true, schema: { type: "string" } }],
        post: {
          summary: "Queue a workload and cycle-time summary",
          security: sessionSecurity,
          responses: {
            "202": {
              description: "Queued, or reused for this requester within the current deduplication window.",
              content: { "application/json": { example: { jobId: "a".repeat(64) } } }
            },
            "401": { description: "Authentication is missing or invalid." },
            "403": { description: "Request origin is not allowed." },
            "404": { description: "Organization is not visible to the caller." },
            "503": { description: "The analytics queue is unavailable." }
          }
        }
      },
      "/api/v1/organizations/{organizationId}/analytics/summary/jobs/{jobId}": {
        parameters: [
          { name: "organizationId", in: "path", required: true, schema: { type: "string" } },
          { name: "jobId", in: "path", required: true, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } }
        ],
        get: {
          summary: "Read your background summary status",
          security: sessionSecurity,
          responses: {
            "200": {
              description: "Pending, failed, expired on a workspace change, or completed with the summary.",
              content: { "application/json": { example: { status: "pending" } } }
            },
            "401": { description: "Authentication is missing or invalid." },
            "404": { description: "Job is missing, expired from storage, or outside the caller's access." },
            "503": { description: "The analytics queue is unavailable." }
          }
        }
      },
      "/api/v1/health": {
        get: {
          summary: "Check API health",
          responses: {
            "200": probeResponse("The API is healthy.", "ok")
          }
        }
      },
      "/api/v1/ready": {
        get: {
          summary: "Check PostgreSQL readiness",
          responses: {
            "200": probeResponse("The read-only database probe succeeded.", "ready"),
            "503": probeResponse("The database is unavailable or did not respond before the timeout.", "unavailable")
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
            "200": { description: "Returns a safe user profile and sets HttpOnly access and refresh cookies." },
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
      "/api/v1/auth/refresh": {
        post: {
          summary: "Rotate the current refresh credential",
          security: [{ refreshCookieAuth: [] }],
          responses: {
            "204": { description: "Rotates the refresh cookie and issues a short-lived access cookie." },
            "401": { description: "The refresh credential is missing, expired, revoked or reused." },
            "403": { description: "The browser origin is not allowed." }
          }
        }
      },
      "/api/v1/auth/logout": {
        post: {
          summary: "End the current session",
          security: [...sessionSecurity, { refreshCookieAuth: [] }, {}],
          responses: {
            "204": { description: "Revokes the identified session and clears both session cookies. Repeated logout is safe." },
            "403": { description: "The browser origin is not allowed." }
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
        cookieAuth: { type: "apiKey", in: "cookie", name: "worksphere_access" },
        refreshCookieAuth: { type: "apiKey", in: "cookie", name: "worksphere_refresh" }
      }
    }
  });
});
