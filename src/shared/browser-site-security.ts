export interface BrowserSiteCertificate {
  subject: string;
  issuer: string;
  /** Milliseconds since the Unix epoch. */
  validFrom: number | null;
  validTo: number | null;
  serialNumber: string;
  fingerprint256: string;
}

export interface BrowserSiteSecurity {
  origin: string;
  status: 'http' | 'secure' | 'insecure' | 'certificate-error' | 'unknown';
  protocol: string;
  cipher: string;
  error: string;
  certificates: BrowserSiteCertificate[];
  fileSystemPermission: 'allow' | 'block' | 'ask';
}

export interface BrowserSiteSecurityBridge {
  read(tabId: string): Promise<BrowserSiteSecurity | null>;
  readCookieCount(tabId: string): Promise<{ origin: string; count: number } | null>;
  onChanged(listener: (tabId: string) => void): () => void;
}
