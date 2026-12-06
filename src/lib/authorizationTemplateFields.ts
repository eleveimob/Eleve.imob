// Gerado por scripts/build-authorization-template.py — não editar à mão.
// Coordenadas em pontos PDF, origem no canto superior esquerdo da página.

export type TemplateField = { page: number; x: number; y: number; w: number; h: number; size: number; run: boolean };
export type TemplateCheck = { page: number; cx: number; cy: number };

export const AUTHORIZATION_TEMPLATE_URL = "/documentos/autorizacao-comercializacao-modelo.pdf";

export const AUTHORIZATION_FIELDS: Record<string, TemplateField> = {
  "propertyCode": {
    "page": 0,
    "x": 200.8,
    "y": 131.0,
    "w": 61.1,
    "h": 18.9,
    "size": 10,
    "run": false
  },
  "captorName": {
    "page": 0,
    "x": 419.7,
    "y": 131.0,
    "w": 101.5,
    "h": 18.9,
    "size": 8,
    "run": false
  },
  "ownerName": {
    "page": 0,
    "x": 79.27,
    "y": 170.59,
    "w": 303.05,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "ownerRg": {
    "page": 0,
    "x": 190.49,
    "y": 186.34,
    "w": 101.02,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "ownerCpf": {
    "page": 0,
    "x": 335.9,
    "y": 186.34,
    "w": 141.43,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyStreet": {
    "page": 0,
    "x": 119.34,
    "y": 249.34,
    "w": 336.73,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyNumber": {
    "page": 0,
    "x": 475.21,
    "y": 249.34,
    "w": 33.68,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyComplement": {
    "page": 0,
    "x": 130.78,
    "y": 265.09,
    "w": 53.88,
    "h": 12.87,
    "size": 8,
    "run": true
  },
  "propertyNeighborhood": {
    "page": 0,
    "x": 218.35,
    "y": 265.09,
    "w": 107.76,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyCity": {
    "page": 0,
    "x": 366.65,
    "y": 265.09,
    "w": 141.43,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyState": {
    "page": 0,
    "x": 95.07,
    "y": 280.84,
    "w": 107.76,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyZip": {
    "page": 0,
    "x": 226.8,
    "y": 280.84,
    "w": 94.29,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "registryNumber": {
    "page": 0,
    "x": 164.4,
    "y": 340.7,
    "w": 123.2,
    "h": 11.5,
    "size": 9,
    "run": false
  },
  "iptuCode": {
    "page": 0,
    "x": 370.1,
    "y": 340.7,
    "w": 145.8,
    "h": 11.5,
    "size": 9,
    "run": false
  },
  "condominiumValue": {
    "page": 0,
    "x": 162.27,
    "y": 357.81,
    "w": 80.82,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "iptuValue": {
    "page": 0,
    "x": 312.14,
    "y": 357.81,
    "w": 74.08,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "propertyValue": {
    "page": 0,
    "x": 267.93,
    "y": 454.12,
    "w": 121.22,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "obsLine1": {
    "page": 0,
    "x": 81.96,
    "y": 508.17,
    "w": 437.74,
    "h": 12.87,
    "size": 8,
    "run": true
  },
  "obsLine2": {
    "page": 0,
    "x": 61.77,
    "y": 523.92,
    "w": 457.95,
    "h": 12.87,
    "size": 8,
    "run": true
  },
  "ownerName2": {
    "page": 1,
    "x": 95.6,
    "y": 122.5,
    "w": 421.6,
    "h": 13.0,
    "size": 9,
    "run": false
  },
  "ownerCpf2": {
    "page": 1,
    "x": 86.8,
    "y": 138.0,
    "w": 123.7,
    "h": 13.0,
    "size": 9,
    "run": false
  },
  "ownerRg2": {
    "page": 1,
    "x": 230.3,
    "y": 138.0,
    "w": 117.7,
    "h": 12.6,
    "size": 9,
    "run": false
  },
  "ownerAddress": {
    "page": 1,
    "x": 109.6,
    "y": 154.0,
    "w": 407.0,
    "h": 12.8,
    "size": 8,
    "run": false
  },
  "ownerEmail": {
    "page": 1,
    "x": 97.9,
    "y": 169.0,
    "w": 163.8,
    "h": 12.8,
    "size": 9,
    "run": false
  },
  "ownerPhone": {
    "page": 1,
    "x": 311.6,
    "y": 169.0,
    "w": 205.0,
    "h": 12.8,
    "size": 9,
    "run": false
  },
  "dateDay": {
    "page": 1,
    "x": 139.94,
    "y": 293.09,
    "w": 40.41,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "dateMonth": {
    "page": 1,
    "x": 194.71,
    "y": 293.09,
    "w": 148.16,
    "h": 12.87,
    "size": 9,
    "run": true
  },
  "dateYear": {
    "page": 1,
    "x": 354.78,
    "y": 293.09,
    "w": 67.35,
    "h": 12.87,
    "size": 9,
    "run": true
  }
};

export const AUTHORIZATION_CHECKS: Record<string, TemplateCheck> = {
  "financingYes": {
    "page": 0,
    "cx": 285.16,
    "cy": 380.54
  },
  "financingNo": {
    "page": 0,
    "cx": 339.2,
    "cy": 380.54
  },
  "averbadoYes": {
    "page": 0,
    "cx": 401.61,
    "cy": 396.34
  },
  "averbadoNo": {
    "page": 0,
    "cx": 458.11,
    "cy": 396.34
  },
  "saleAuthorized": {
    "page": 0,
    "cx": 67.38,
    "cy": 461.15
  },
  "exclusiveYes": {
    "page": 0,
    "cx": 416.16,
    "cy": 477.5
  },
  "exclusiveNo": {
    "page": 0,
    "cx": 462.84,
    "cy": 477.5
  }
};

export const AUTHORIZATION_LAYOUT = {
  "ownerSignature": {
    "page": 1,
    "x0": 185.8,
    "x1": 406.8,
    "lineY": 392.0
  },
  "brokerSignature": {
    "page": 1,
    "x0": 185.8,
    "x1": 406.8,
    "lineY": 487.0
  },
  "selfieBox": {
    "page": 1,
    "x": 62.0,
    "y": 515.0,
    "w": 110.0,
    "h": 138.0
  },
  "electronicNote": {
    "page": 1,
    "x": 185.0,
    "y": 527.0,
    "w": 349.0
  },
  "pageWidth": 595.5,
  "pageHeight": 842.25
} as const;
