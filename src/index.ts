#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { EPSFHIRService } from "./services/eps.fhir.service.js";

class EPSMCPServer {
  private server: Server;
  private epsService: EPSFHIRService;

  constructor() {
    this.server = new Server(
      {
        name: "eps-mcp-server",
        version: "1.0.0",
      },
      {
        capabilities: {
          resources: {},
          tools: {},
          prompts: {},
        },
      }
    );

    this.epsService = new EPSFHIRService();
    this.setupHandlers();
  }

  private setupHandlers() {
    // Tools handler
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: "search_prescriptions",
          description: "Search for prescriptions using FHIR Bundle endpoint",
          inputSchema: {
            type: "object",
            properties: {
              patient_identifier: {
                type: "string",
                description: "NHS number or patient identifier",
              },
              status: {
                type: "string",
                description: "Prescription status (active, completed, etc.)",
                enum: ["active", "completed", "cancelled", "draft"],
              },
              date_from: {
                type: "string",
                description: "Search from date (YYYY-MM-DD format)",
              },
              date_to: {
                type: "string",
                description: "Search to date (YYYY-MM-DD format)",
              },
            },
            required: ["patient_identifier"],
          },
        },
        {
          name: "get_prescription_details",
          description: "Get detailed information about a specific prescription",
          inputSchema: {
            type: "object",
            properties: {
              prescription_id: {
                type: "string",
                description: "Unique prescription identifier",
              },
            },
            required: ["prescription_id"],
          },
        },
        {
          name: "track_prescription_status",
          description: "Track the status of prescription dispensing",
          inputSchema: {
            type: "object",
            properties: {
              prescription_id: {
                type: "string",
                description: "Prescription ID to track",
              },
            },
            required: ["prescription_id"],
          },
        },
        {
          name: "find_dispensing_sites",
          description:
            "Find pharmacy locations that can dispense prescriptions",
          inputSchema: {
            type: "object",
            properties: {
              postcode: {
                type: "string",
                description: "Postcode to search near",
              },
              radius: {
                type: "number",
                description: "Search radius in miles",
                default: 5,
              },
              service_type: {
                type: "string",
                description: "Type of pharmacy service",
                enum: ["community", "distance_selling", "appliance_contractor"],
              },
            },
            required: ["postcode"],
          },
        },
        {
          name: "validate_fhir_resource",
          description: "Validate FHIR resources against EPS profiles",
          inputSchema: {
            type: "object",
            properties: {
              resource_type: {
                type: "string",
                description: "FHIR resource type",
                enum: [
                  "Bundle",
                  "MedicationRequest",
                  "Patient",
                  "Practitioner",
                  "Organization",
                ],
              },
              resource_data: {
                type: "object",
                description: "FHIR resource JSON data to validate",
              },
            },
            required: ["resource_type", "resource_data"],
          },
        },
      ],
    }));

    // Tool execution handler
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case "search_prescriptions":
            return await this.epsService.searchPrescriptions(args || {});

          case "get_prescription_details":
            if (!args?.prescription_id) {
              throw new McpError(
                ErrorCode.InvalidParams,
                "prescription_id is required"
              );
            }
            return await this.epsService.getPrescriptionDetails(
              args.prescription_id as string
            );

          case "track_prescription_status":
            if (!args?.prescription_id) {
              throw new McpError(
                ErrorCode.InvalidParams,
                "prescription_id is required"
              );
            }
            return await this.epsService.trackPrescriptionStatus(
              args.prescription_id as string
            );

          case "find_dispensing_sites":
            return await this.epsService.findDispensingSites(args || {});

          case "validate_fhir_resource":
            if (!args?.resource_type || !args?.resource_data) {
              throw new McpError(
                ErrorCode.InvalidParams,
                "resource_type and resource_data are required"
              );
            }
            return await this.epsService.validateFHIRResource(
              args.resource_type as string,
              args.resource_data
            );

          default:
            throw new McpError(
              ErrorCode.MethodNotFound,
              `Unknown tool: ${name}`
            );
        }
      } catch (error) {
        if (error instanceof McpError) {
          throw error;
        }
        throw new McpError(
          ErrorCode.InternalError,
          `Tool execution failed: ${error}`
        );
      }
    });

    // Resources handler
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [
        {
          uri: "eps://api/specification",
          name: "EPS FHIR API Specification",
          description:
            "Complete API specification for Electronic Prescription Service FHIR API",
          mimeType: "application/json",
        },
        {
          uri: "eps://examples/prescription-bundle",
          name: "Sample Prescription Bundle",
          description: "Example FHIR Bundle containing prescription data",
          mimeType: "application/json",
        },
        {
          uri: "eps://examples/medication-request",
          name: "Sample Medication Request",
          description: "Example FHIR MedicationRequest resource",
          mimeType: "application/json",
        },
        {
          uri: "eps://documentation/profiles",
          name: "FHIR Profiles Documentation",
          description:
            "Documentation for EPS-specific FHIR profiles and extensions",
          mimeType: "text/markdown",
        },
        {
          uri: "eps://reference/error-codes",
          name: "EPS Error Codes Reference",
          description:
            "Complete reference of EPS API error codes and their meanings",
          mimeType: "text/markdown",
        },
      ],
    }));

    // Resource reading handler
    this.server.setRequestHandler(
      ReadResourceRequestSchema,
      async (request) => {
        const { uri } = request.params;
        return await this.epsService.readResource(uri);
      }
    );

    // Prompts handler
    this.server.setRequestHandler(ListPromptsRequestSchema, async () => ({
      prompts: [
        {
          name: "analyze_prescription_data",
          description:
            "Analyze prescription data for insights and recommendations",
          arguments: [
            {
              name: "prescription_data",
              description: "FHIR Bundle or MedicationRequest data to analyze",
              required: true,
            },
            {
              name: "focus_area",
              description: "Specific area to focus analysis on",
              required: false,
            },
          ],
        },
        {
          name: "explain_fhir_structure",
          description:
            "Explain the structure and meaning of EPS FHIR resources",
          arguments: [
            {
              name: "resource_type",
              description: "FHIR resource type to explain",
              required: true,
            },
            {
              name: "detail_level",
              description: "Level of detail (basic, intermediate, advanced)",
              required: false,
            },
          ],
        },
        {
          name: "prescription_workflow_guide",
          description:
            "Generate a guide for prescription workflows and processes",
          arguments: [
            {
              name: "workflow_type",
              description:
                "Type of workflow (prescribing, dispensing, tracking)",
              required: true,
            },
            {
              name: "user_role",
              description:
                "User role (prescriber, pharmacist, patient, developer)",
              required: false,
            },
          ],
        },
      ],
    }));

    // Prompt execution handler
    this.server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      return await this.epsService.getPrompt(name, args || {});
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("EPS MCP Server running on stdio");
  }
}

const server = new EPSMCPServer();
server.run().catch(console.error);
