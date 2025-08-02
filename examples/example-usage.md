# EPS MCP Server Usage Examples

This document provides practical examples of using the EPS MCP Server with various MCP clients.

## Basic Tool Usage

### Searching for Prescriptions

```json
{
  "method": "tools/call",
  "params": {
    "name": "search_prescriptions",
    "arguments": {
      "patient_identifier": "9446041481",
      "status": "active",
      "date_from": "2024-01-01"
    }
  }
}
```

**Response:**
```
Found 3 prescription(s):

1. Prescription ID: rx-001
   Status: active
   Medication: Paracetamol 500mg tablets
   Authored: 2024-01-15T10:30:00Z
   Prescriber: Dr. Smith

2. Prescription ID: rx-002
   Status: active
   Medication: Ibuprofen 200mg tablets
   Authored: 2024-01-10T14:20:00Z
   Prescriber: Dr. Jones
```

### Getting Prescription Details

```json
{
  "method": "tools/call",
  "params": {
    "name": "get_prescription_details",
    "arguments": {
      "prescription_id": "rx-001"
    }
  }
}
```

**Response:**
```
Prescription Details:

ID: rx-001
Status: active
Intent: order
Priority: routine
Authored On: 2024-01-15T10:30:00Z
Medication: Paracetamol 500mg tablets
Dosage: Take 1-2 tablets every 4-6 hours as needed
Quantity: 100 tablets
Prescriber: Dr. Smith
Patient: John Doe
```

### Finding Dispensing Sites

```json
{
  "method": "tools/call", 
  "params": {
    "name": "find_dispensing_sites",
    "arguments": {
      "postcode": "SW1A 1AA",
      "radius": 5,
      "service_type": "community"
    }
  }
}
```

**Response:**
```
Dispensing Sites near SW1A 1AA:

1. Boots Pharmacy
   Type: Community Pharmacy
   Address: 123 High Street, London, SW1A 1AA
   Phone: 020 1234 5678

2. Lloyds Pharmacy
   Type: Community Pharmacy  
   Address: 456 Main Road, London, SW1A 2BB
   Phone: 020 8765 4321
```

### Tracking Prescription Status

```json
{
  "method": "tools/call",
  "params": {
    "name": "track_prescription_status", 
    "arguments": {
      "prescription_id": "rx-001"
    }
  }
}
```

**Response:**
```
Prescription Tracking - ID: rx-001

Current Status: active
Medication: Paracetamol 500mg tablets

Dispensing History:
  1. completed - 2024-01-16T09:30:00Z
     Pharmacy: Boots Pharmacy
     Quantity: 100 tablets
```

### Validating FHIR Resources

```json
{
  "method": "tools/call",
  "params": {
    "name": "validate_fhir_resource",
    "arguments": {
      "resource_type": "MedicationRequest",
      "resource_data": {
        "resourceType": "MedicationRequest",
        "id": "example-prescription",
        "status": "active",
        "intent": "order",
        "subject": {
          "reference": "Patient/example-patient"
        },
        "requester": {
          "reference": "Practitioner/example-prescriber"
        }
      }
    }
  }
}
```

**Response:**
```
FHIR MedicationRequest Validation Result:

✅ Resource is valid according to EPS MedicationRequest profile

Warnings:
  1. Missing recommended field: medicationCodeableConcept
  2. Missing recommended field: dosageInstruction
```

## Resource Usage

### Getting API Specification

```json
{
  "method": "resources/read",
  "params": {
    "uri": "eps://api/specification"
  }
}
```

### Getting Example Resources

```json
{
  "method": "resources/read",
  "params": {
    "uri": "eps://examples/prescription-bundle"
  }
}
```

### Getting Documentation

```json
{
  "method": "resources/read", 
  "params": {
    "uri": "eps://documentation/profiles"
  }
}
```

## Prompt Usage

### Analyzing Prescription Data

```json
{
  "method": "prompts/get",
  "params": {
    "name": "analyze_prescription_data",
    "arguments": {
      "prescription_data": {
        "resourceType": "MedicationRequest",
        "id": "rx-001",
        "status": "active",
        "medicationCodeableConcept": {
          "coding": [{
            "system": "http://snomed.info/sct",
            "code": "322236009",
            "display": "Paracetamol 500mg tablets"
          }]
        }
      },
      "focus_area": "safety"
    }
  }
}
```

### Explaining FHIR Structure

```json
{
  "method": "prompts/get",
  "params": {
    "name": "explain_fhir_structure",
    "arguments": {
      "resource_type": "MedicationRequest",
      "detail_level": "intermediate"
    }
  }
}
```

### Getting Workflow Guide

```json
{
  "method": "prompts/get",
  "params": {
    "name": "prescription_workflow_guide",
    "arguments": {
      "workflow_type": "prescribing",
      "user_role": "developer"
    }
  }
}
```

## Integration Examples

### Using with Claude Desktop

Add to your Claude Desktop configuration:

```json
{
  "mcpServers": {
    "eps-fhir": {
      "command": "node",
      "args": ["/path/to/eps-mcp/dist/index.js"]
    }
  }
}
```

Then in Claude Desktop:
```
Search for active prescriptions for NHS number 9446041481 from January 2024
```

### Using with MCP Inspector

Start the MCP Inspector:
```bash
npx @modelcontextprotocol/inspector
```

Connect to the server:
```bash
node dist/index.js
```

### Using with Custom MCP Client

```typescript
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'node',
  args: ['./dist/index.js']
});

const client = new Client({
  name: 'eps-client',
  version: '1.0.0'
}, {
  capabilities: {}
});

await client.connect(transport);

// Search for prescriptions
const result = await client.request({
  method: 'tools/call',
  params: {
    name: 'search_prescriptions',
    arguments: {
      patient_identifier: '9446041481'
    }
  }
});

console.log(result);
```

## Error Handling Examples

### Invalid Parameters

```json
{
  "method": "tools/call",
  "params": {
    "name": "search_prescriptions",
    "arguments": {
      "status": "invalid_status"
    }
  }
}
```

**Response:**
```json
{
  "error": {
    "code": -32602,
    "message": "Invalid params: status must be one of: active, completed, cancelled, draft"
  }
}
```

### Missing Required Fields

```json
{
  "method": "tools/call",
  "params": {
    "name": "get_prescription_details",
    "arguments": {}
  }
}
```

**Response:**
```json
{
  "error": {
    "code": -32602,
    "message": "prescription_id is required"
  }
}
```

### API Errors

When the EPS API returns an error:

**Response:**
```json
{
  "error": {
    "code": -32603,
    "message": "EPS API Error: 404 - {\"error\": \"Prescription not found\"}"
  }
}
```

## Best Practices

### 1. Always Handle Errors
```typescript
try {
  const result = await client.request({
    method: 'tools/call',
    params: {
      name: 'search_prescriptions',
      arguments: { patient_identifier: '9446041481' }
    }
  });
} catch (error) {
  console.error('Search failed:', error.message);
}
```

### 2. Use Appropriate Search Parameters
```json
{
  "patient_identifier": "9446041481",
  "status": "active",
  "date_from": "2024-01-01",
  "date_to": "2024-12-31"
}
```

### 3. Validate Data Before Processing
Use the `validate_fhir_resource` tool before processing FHIR data:

```json
{
  "name": "validate_fhir_resource",
  "arguments": {
    "resource_type": "MedicationRequest",
    "resource_data": { ... }
  }
}
```

### 4. Use Resources for Documentation
Access built-in documentation instead of hardcoding knowledge:

```json
{
  "method": "resources/read",
  "params": {
    "uri": "eps://reference/error-codes"
  }
}
``` 