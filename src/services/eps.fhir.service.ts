import axios, { AxiosInstance, AxiosResponse } from "axios";
import { z } from "zod";
import {
  McpError,
  ErrorCode,
  TextContent,
  ImageContent,
  EmbeddedResource,
} from "@modelcontextprotocol/sdk/types.js";

// Zod schemas for validation
const PrescriptionSearchSchema = z.object({
  patient_identifier: z.string(),
  status: z.enum(["active", "completed", "cancelled", "draft"]).optional(),
  date_from: z.string().optional(),
  date_to: z.string().optional(),
});

const DispensingSiteSearchSchema = z.object({
  postcode: z.string(),
  radius: z.number().optional().default(5),
  service_type: z
    .enum(["community", "distance_selling", "appliance_contractor"])
    .optional(),
});

const FHIRResourceTypes = z.enum([
  "Bundle",
  "MedicationRequest",
  "Patient",
  "Practitioner",
  "Organization",
]);

export class EPSFHIRService {
  private apiClient: AxiosInstance;
  private readonly baseUrl =
    "https://api.service.nhs.uk/electronic-prescriptions";
  private readonly sandboxUrl =
    "https://sandbox.api.service.nhs.uk/electronic-prescriptions";

  constructor(useSandbox: boolean = true) {
    const baseURL = useSandbox ? this.sandboxUrl : this.baseUrl;

    this.apiClient = axios.create({
      baseURL,
      timeout: 30000,
      headers: {
        "Content-Type": "application/fhir+json",
        Accept: "application/fhir+json",
        "X-Request-ID": this.generateRequestId(),
      },
    });

    // Add response interceptor for error handling
    this.apiClient.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error.response) {
          throw new McpError(
            ErrorCode.InternalError,
            `EPS API Error: ${error.response.status} - ${JSON.stringify(
              error.response.data
            )}`
          );
        }
        throw new McpError(
          ErrorCode.InternalError,
          `Network Error: ${error.message}`
        );
      }
    );
  }

  private generateRequestId(): string {
    return `eps-mcp-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  async searchPrescriptions(params: unknown) {
    const validatedParams = PrescriptionSearchSchema.parse(params);

    try {
      // Build query parameters
      const queryParams = new URLSearchParams();
      queryParams.append(
        "patient:identifier",
        validatedParams.patient_identifier
      );

      if (validatedParams.status) {
        queryParams.append("status", validatedParams.status);
      }
      if (validatedParams.date_from) {
        queryParams.append("authored-on", `ge${validatedParams.date_from}`);
      }
      if (validatedParams.date_to) {
        queryParams.append("authored-on", `le${validatedParams.date_to}`);
      }

      const response = await this.apiClient.get(
        `/Bundle?${queryParams.toString()}`
      );

      return {
        content: [
          {
            type: "text" as const,
            text: this.formatPrescriptionSearchResults(response.data),
          },
        ],
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to search prescriptions: ${error}`
      );
    }
  }

  async getPrescriptionDetails(prescriptionId: string) {
    try {
      const response = await this.apiClient.get(
        `/MedicationRequest/${prescriptionId}`
      );

      return {
        content: [
          {
            type: "text" as const,
            text: this.formatPrescriptionDetails(response.data),
          },
        ],
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get prescription details: ${error}`
      );
    }
  }

  async trackPrescriptionStatus(prescriptionId: string) {
    try {
      // Get the prescription and its related dispensing events
      const [prescriptionResponse, dispensingResponse] = await Promise.all([
        this.apiClient.get(`/MedicationRequest/${prescriptionId}`),
        this.apiClient.get(
          `/MedicationDispense?prescription=${prescriptionId}`
        ),
      ]);

      return {
        content: [
          {
            type: "text" as const,
            text: this.formatPrescriptionTracking(
              prescriptionResponse.data,
              dispensingResponse.data
            ),
          },
        ],
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to track prescription: ${error}`
      );
    }
  }

  async findDispensingSites(params: unknown) {
    const validatedParams = DispensingSiteSearchSchema.parse(params);

    try {
      // This would typically use the NHS Service Search API
      // For now, we'll simulate with the organization endpoint
      const queryParams = new URLSearchParams();
      queryParams.append("address-postalcode", validatedParams.postcode);
      if (validatedParams.service_type) {
        queryParams.append("type", validatedParams.service_type);
      }

      const response = await this.apiClient.get(
        `/Organization?${queryParams.toString()}`
      );

      return {
        content: [
          {
            type: "text" as const,
            text: this.formatDispensingSites(
              response.data,
              validatedParams.postcode
            ),
          },
        ],
      };
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to find dispensing sites: ${error}`
      );
    }
  }

  async validateFHIRResource(resourceType: string, resourceData: unknown) {
    const validatedType = FHIRResourceTypes.parse(resourceType);

    try {
      // Basic structural validation
      if (!resourceData || typeof resourceData !== "object") {
        throw new Error("Invalid resource data: must be a valid JSON object");
      }

      const resource = resourceData as Record<string, unknown>;

      // Check basic FHIR resource structure
      if (resource.resourceType !== validatedType) {
        throw new Error(
          `Resource type mismatch: expected ${validatedType}, got ${resource.resourceType}`
        );
      }

      // Perform EPS-specific validation based on resource type
      const validationResult = this.performEPSValidation(
        validatedType,
        resource
      );

      return {
        content: [
          {
            type: "text" as const,
            text: this.formatValidationResult(validatedType, validationResult),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Validation failed for ${validatedType}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          },
        ],
      };
    }
  }

  async readResource(uri: string) {
    const uriParts = uri.split("://")[1]?.split("/");
    if (!uriParts || uriParts[0] !== "eps") {
      throw new McpError(ErrorCode.InvalidParams, `Invalid URI format: ${uri}`);
    }

    const resourceType = uriParts[1];
    const resourceName = uriParts[2];

    try {
      switch (resourceType) {
        case "api":
          return this.getAPISpecification();
        case "examples":
          return this.getExampleResource(resourceName);
        case "documentation":
          return this.getDocumentation(resourceName);
        case "reference":
          return this.getReference(resourceName);
        default:
          throw new McpError(
            ErrorCode.InvalidParams,
            `Unknown resource type: ${resourceType}`
          );
      }
    } catch (error) {
      if (error instanceof McpError) throw error;
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to read resource: ${error}`
      );
    }
  }

  async getPrompt(name: string, args: Record<string, unknown>) {
    switch (name) {
      case "analyze_prescription_data":
        return this.generatePrescriptionAnalysisPrompt(args);
      case "explain_fhir_structure":
        return this.generateFHIRExplanationPrompt(args);
      case "prescription_workflow_guide":
        return this.generateWorkflowGuidePrompt(args);
      default:
        throw new McpError(ErrorCode.MethodNotFound, `Unknown prompt: ${name}`);
    }
  }

  private formatPrescriptionSearchResults(data: unknown): string {
    // Format FHIR Bundle response for prescription search
    const bundle = data as any;
    if (!bundle.entry || bundle.entry.length === 0) {
      return "No prescriptions found for the specified criteria.";
    }

    let result = `Found ${
      bundle.total || bundle.entry.length
    } prescription(s):\n\n`;

    bundle.entry.forEach((entry: any, index: number) => {
      const prescription = entry.resource;
      result += `${index + 1}. Prescription ID: ${prescription.id}\n`;
      result += `   Status: ${prescription.status}\n`;
      result += `   Medication: ${this.extractMedicationInfo(prescription)}\n`;
      result += `   Authored: ${prescription.authoredOn}\n`;
      result += `   Prescriber: ${this.extractPrescriberInfo(
        prescription
      )}\n\n`;
    });

    return result;
  }

  private formatPrescriptionDetails(data: unknown): string {
    const prescription = data as any;

    let result = `Prescription Details:\n\n`;
    result += `ID: ${prescription.id}\n`;
    result += `Status: ${prescription.status}\n`;
    result += `Intent: ${prescription.intent}\n`;
    result += `Priority: ${prescription.priority || "routine"}\n`;
    result += `Authored On: ${prescription.authoredOn}\n`;
    result += `Medication: ${this.extractMedicationInfo(prescription)}\n`;
    result += `Dosage: ${this.extractDosageInfo(prescription)}\n`;
    result += `Quantity: ${this.extractQuantityInfo(prescription)}\n`;
    result += `Prescriber: ${this.extractPrescriberInfo(prescription)}\n`;
    result += `Patient: ${this.extractPatientInfo(prescription)}\n`;

    if (prescription.note && prescription.note.length > 0) {
      result += `Notes: ${prescription.note
        .map((n: any) => n.text)
        .join("; ")}\n`;
    }

    return result;
  }

  private formatPrescriptionTracking(
    prescription: unknown,
    dispensing: unknown
  ): string {
    const prescriptionData = prescription as any;
    const dispensingData = dispensing as any;

    let result = `Prescription Tracking - ID: ${prescriptionData.id}\n\n`;
    result += `Current Status: ${prescriptionData.status}\n`;
    result += `Medication: ${this.extractMedicationInfo(prescriptionData)}\n\n`;

    if (dispensingData.entry && dispensingData.entry.length > 0) {
      result += `Dispensing History:\n`;
      dispensingData.entry.forEach((entry: any, index: number) => {
        const dispense = entry.resource;
        result += `  ${index + 1}. ${dispense.status} - ${
          dispense.whenHandedOver || dispense.whenPrepared
        }\n`;
        result += `     Pharmacy: ${this.extractPharmacyInfo(dispense)}\n`;
        result += `     Quantity: ${this.extractDispensedQuantity(
          dispense
        )}\n\n`;
      });
    } else {
      result += `No dispensing events recorded yet.\n`;
    }

    return result;
  }

  private formatDispensingSites(data: unknown, postcode: string): string {
    const bundle = data as any;

    let result = `Dispensing Sites near ${postcode}:\n\n`;

    if (!bundle.entry || bundle.entry.length === 0) {
      return result + "No dispensing sites found in the specified area.";
    }

    bundle.entry.forEach((entry: any, index: number) => {
      const org = entry.resource;
      result += `${index + 1}. ${org.name}\n`;
      result += `   Type: ${this.extractOrganizationType(org)}\n`;
      result += `   Address: ${this.extractAddress(org)}\n`;
      if (org.telecom) {
        result += `   Phone: ${this.extractPhone(org)}\n`;
      }
      result += `\n`;
    });

    return result;
  }

  private formatValidationResult(resourceType: string, result: any): string {
    let output = `FHIR ${resourceType} Validation Result:\n\n`;

    if (result.isValid) {
      output += `✅ Resource is valid according to EPS ${resourceType} profile\n\n`;
      if (result.warnings && result.warnings.length > 0) {
        output += `Warnings:\n`;
        result.warnings.forEach((warning: string, index: number) => {
          output += `  ${index + 1}. ${warning}\n`;
        });
      }
    } else {
      output += `❌ Resource validation failed\n\n`;
      output += `Errors:\n`;
      result.errors.forEach((error: string, index: number) => {
        output += `  ${index + 1}. ${error}\n`;
      });
    }

    return output;
  }

  private performEPSValidation(
    resourceType: string,
    resource: Record<string, unknown>
  ) {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Basic validation rules for each resource type
    switch (resourceType) {
      case "MedicationRequest":
        if (!resource.id) errors.push("Missing required field: id");
        if (!resource.status) errors.push("Missing required field: status");
        if (!resource.intent) errors.push("Missing required field: intent");
        if (!resource.subject)
          errors.push("Missing required field: subject (patient)");
        if (!resource.requester)
          errors.push("Missing required field: requester (prescriber)");
        break;

      case "Bundle":
        if (!resource.type) errors.push("Missing required field: type");
        if (!resource.entry) errors.push("Missing required field: entry");
        break;

      case "Patient":
        if (!resource.identifier)
          errors.push("Missing required field: identifier (NHS number)");
        break;

      // Add more validation rules as needed
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  private getAPISpecification() {
    const specification = {
      openapi: "3.0.0",
      info: {
        title: "Electronic Prescription Service FHIR API",
        version: "1.0.0",
        description:
          "FHIR R4 API for electronic prescription services in the NHS",
      },
      servers: [
        {
          url: "https://api.service.nhs.uk/electronic-prescriptions",
          description: "Production server",
        },
        {
          url: "https://sandbox.api.service.nhs.uk/electronic-prescriptions",
          description: "Sandbox server",
        },
      ],
      paths: {
        "/Bundle": {
          get: {
            summary: "Search for prescription bundles",
            parameters: [
              {
                name: "patient:identifier",
                in: "query",
                required: true,
                schema: { type: "string" },
                description: "NHS number",
              },
            ],
          },
        },
      },
    };

    return {
      contents: [
        {
          type: "text" as const,
          text: JSON.stringify(specification, null, 2),
        },
      ],
    };
  }

  private getExampleResource(resourceName: string) {
    const examples: Record<string, any> = {
      "prescription-bundle": {
        resourceType: "Bundle",
        id: "example-prescription-bundle",
        type: "searchset",
        total: 1,
        entry: [
          {
            resource: {
              resourceType: "MedicationRequest",
              id: "example-prescription",
              status: "active",
              intent: "order",
              medicationCodeableConcept: {
                coding: [
                  {
                    system: "http://snomed.info/sct",
                    code: "322236009",
                    display: "Paracetamol 500mg tablets",
                  },
                ],
              },
            },
          },
        ],
      },
      "medication-request": {
        resourceType: "MedicationRequest",
        id: "example-prescription",
        status: "active",
        intent: "order",
        medicationCodeableConcept: {
          coding: [
            {
              system: "http://snomed.info/sct",
              code: "322236009",
              display: "Paracetamol 500mg tablets",
            },
          ],
        },
        subject: {
          reference: "Patient/example-patient",
        },
        authoredOn: "2024-01-15T10:30:00Z",
        requester: {
          reference: "Practitioner/example-prescriber",
        },
      },
    };

    const example = examples[resourceName];
    if (!example) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown example resource: ${resourceName}`
      );
    }

    return {
      contents: [
        {
          type: "text" as const,
          text: JSON.stringify(example, null, 2),
        },
      ],
    };
  }

  private getDocumentation(resourceName: string) {
    const docs: Record<string, string> = {
      profiles: `# EPS FHIR Profiles

## MedicationRequest Profile
The EPS MedicationRequest profile extends the base FHIR MedicationRequest resource with NHS-specific requirements.

### Required Elements:
- \`id\`: Unique prescription identifier
- \`status\`: Prescription status (active, completed, cancelled, etc.)
- \`intent\`: Must be 'order' for prescriptions
- \`subject\`: Reference to Patient resource
- \`requester\`: Reference to Practitioner resource

### Extensions:
- \`prescription-type\`: Acute, repeat, or repeat-dispensing
- \`controlled-drug-schedule\`: For controlled substances

## Bundle Profile
EPS Bundles are used to group related prescription resources.

### Types:
- \`searchset\`: Results from prescription searches
- \`transaction\`: Prescription submission bundles
- \`collection\`: Prescription tracking bundles
      `,
    };

    const doc = docs[resourceName];
    if (!doc) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown documentation: ${resourceName}`
      );
    }

    return {
      contents: [
        {
          type: "text" as const,
          text: doc,
        },
      ],
    };
  }

  private getReference(resourceName: string) {
    const references: Record<string, string> = {
      "error-codes": `# EPS API Error Codes

## HTTP Status Codes

### 400 Bad Request
- **INVALID_NHS_NUMBER**: NHS number format is invalid
- **MISSING_REQUIRED_FIELD**: Required field missing from request
- **INVALID_DATE_FORMAT**: Date parameter in wrong format

### 401 Unauthorized
- **INVALID_ACCESS_TOKEN**: Access token is invalid or expired
- **INSUFFICIENT_SCOPE**: Token lacks required scope

### 403 Forbidden
- **ACCESS_DENIED**: User lacks permission for requested resource
- **PATIENT_ACCESS_RESTRICTED**: Patient record access restricted

### 404 Not Found
- **PRESCRIPTION_NOT_FOUND**: Prescription ID not found
- **PATIENT_NOT_FOUND**: Patient not found

### 500 Internal Server Error
- **SPINE_UNAVAILABLE**: NHS Spine system unavailable
- **INTERNAL_ERROR**: Unexpected server error
      `,
    };

    const reference = references[resourceName];
    if (!reference) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown reference: ${resourceName}`
      );
    }

    return {
      contents: [
        {
          type: "text" as const,
          text: reference,
        },
      ],
    };
  }

  private generatePrescriptionAnalysisPrompt(args: Record<string, unknown>) {
    const prescriptionData = args.prescription_data;
    const focusArea = (args.focus_area as string) || "general";

    return {
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Please analyze the following prescription data with a focus on ${focusArea}:

${JSON.stringify(prescriptionData, null, 2)}

Provide insights on:
1. Medication appropriateness and safety
2. Dosage and administration guidance
3. Potential drug interactions
4. Patient considerations
5. Regulatory compliance (if applicable)

Present your analysis in a clear, structured format suitable for healthcare professionals.`,
          },
        },
      ],
    };
  }

  private generateFHIRExplanationPrompt(args: Record<string, unknown>) {
    const resourceType = args.resource_type as string;
    const detailLevel = (args.detail_level as string) || "intermediate";

    return {
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Please explain the FHIR ${resourceType} resource structure and its usage in the NHS Electronic Prescription Service context.

Detail level: ${detailLevel}

Cover the following aspects:
1. Purpose and use cases in EPS
2. Key elements and their meanings
3. Required vs optional fields
4. NHS-specific extensions and profiles
5. Common patterns and best practices
6. Examples of typical usage

Tailor the explanation to ${detailLevel} level understanding.`,
          },
        },
      ],
    };
  }

  private generateWorkflowGuidePrompt(args: Record<string, unknown>) {
    const workflowType = args.workflow_type as string;
    const userRole = (args.user_role as string) || "developer";

    return {
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Generate a comprehensive guide for the ${workflowType} workflow in the NHS Electronic Prescription Service, targeted at ${userRole}.

Include:
1. Step-by-step process overview
2. Required FHIR resources and their relationships
3. API endpoints and interactions
4. Authentication and authorization requirements
5. Error handling and troubleshooting
6. Best practices and common pitfalls
7. Code examples (if relevant for the role)

Format the guide as a practical reference that can be easily followed.`,
          },
        },
      ],
    };
  }

  // Helper methods for extracting information from FHIR resources
  private extractMedicationInfo(prescription: any): string {
    if (prescription.medicationCodeableConcept) {
      const coding = prescription.medicationCodeableConcept.coding?.[0];
      return coding?.display || coding?.code || "Unknown medication";
    }
    return "Unknown medication";
  }

  private extractPrescriberInfo(prescription: any): string {
    return (
      prescription.requester?.display ||
      prescription.requester?.reference ||
      "Unknown prescriber"
    );
  }

  private extractPatientInfo(prescription: any): string {
    return (
      prescription.subject?.display ||
      prescription.subject?.reference ||
      "Unknown patient"
    );
  }

  private extractDosageInfo(prescription: any): string {
    if (
      prescription.dosageInstruction &&
      prescription.dosageInstruction.length > 0
    ) {
      const dosage = prescription.dosageInstruction[0];
      return dosage.text || "See prescription details";
    }
    return "Not specified";
  }

  private extractQuantityInfo(prescription: any): string {
    if (prescription.dispenseRequest?.quantity) {
      const qty = prescription.dispenseRequest.quantity;
      return `${qty.value} ${qty.unit || ""}`.trim();
    }
    return "Not specified";
  }

  private extractPharmacyInfo(dispense: any): string {
    return dispense.performer?.[0]?.actor?.display || "Unknown pharmacy";
  }

  private extractDispensedQuantity(dispense: any): string {
    if (dispense.quantity) {
      return `${dispense.quantity.value} ${
        dispense.quantity.unit || ""
      }`.trim();
    }
    return "Not specified";
  }

  private extractOrganizationType(org: any): string {
    if (org.type && org.type.length > 0) {
      const coding = org.type[0].coding?.[0];
      return coding?.display || coding?.code || "Unknown type";
    }
    return "Unknown type";
  }

  private extractAddress(org: any): string {
    if (org.address && org.address.length > 0) {
      const addr = org.address[0];
      const parts = [...(addr.line || []), addr.city, addr.postalCode].filter(
        Boolean
      );
      return parts.join(", ");
    }
    return "Address not available";
  }

  private extractPhone(org: any): string {
    const phone = org.telecom?.find((t: any) => t.system === "phone");
    return phone?.value || "Not available";
  }
}
