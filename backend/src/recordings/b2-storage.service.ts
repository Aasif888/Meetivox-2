import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { S3Client, GetBucketAclCommand, HeadObjectCommand, GetObjectCommand, ListObjectVersionsCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { S3Upload } from 'livekit-server-sdk';

export function b2Configuration() {
  const { B2_BUCKET_NAME: bucket, B2_ENDPOINT: endpoint, B2_REGION: region,
    B2_ACCESS_KEY_ID: accessKeyId, B2_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) return null;
  // Keep credentials pinned to the trusted deployment endpoint. The bucket is
  // operator-configured, not supplied by a meeting participant or API caller.
  if (endpoint !== 'https://s3.us-east-005.backblazeb2.com' || region !== 'us-east-005') return null;
  // B2 + S3-compatible naming rules; path-style requests support dotted names.
  if (!/^[a-z0-9][a-z0-9.-]{4,61}[a-z0-9]$/.test(bucket) || bucket.includes('..') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(bucket) || /^(b2-|xn--|sthree-|amzn-s3-demo-)/.test(bucket) ||
      /(-s3alias|--ol-s3|\.mrap|--x-s3|--table-s3)$/.test(bucket)) return null;
  return { bucket, endpoint, region, accessKeyId, secretAccessKey };
}

@Injectable()
export class B2StorageService {
  private deniedDiagnostic?: { at: number; message: string; code: string };
  get configured() { return b2Configuration() !== null; }

  private connection() {
    const config = b2Configuration();
    if (!config) throw new ServiceUnavailableException('Recording storage is not configured.');
    const client = new S3Client({ endpoint: config.endpoint, region: config.region, forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 2 });
    return { config, client };
  }

  async assertPrivate() {
    const { client, config } = this.connection();
    try {
      const acl = await client.send(new GetBucketAclCommand({ Bucket: config.bucket }), { abortSignal: AbortSignal.timeout(10000) });
      if (acl.Grants?.some(grant => grant.Grantee?.URI)) throw new Error('Public bucket');
      if (!acl.Owner?.ID || !acl.Grants?.length) throw new Error('Unverified bucket');
      this.deniedDiagnostic = undefined;
    } catch (cause) {
      const denied = (cause as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 403;
      let message = 'Recording storage privacy could not be verified. Ask the workspace owner to check storage access, then try again.';
      let code = 'STORAGE_PRIVACY_UNVERIFIED';
      if (denied) {
        code = 'STORAGE_ACCESS_DENIED';
        if (this.deniedDiagnostic && Date.now()-this.deniedDiagnostic.at < 30000) {
          message = this.deniedDiagnostic.message;
          code = this.deniedDiagnostic.code;
        }
        else {
          message='Recording storage denied access. Ask the workspace owner to check the storage account and access permissions, then try again.';
          try {
            // S3 reduces account restrictions to AccessDenied. Ask the fixed official
            // authorization endpoint for its code only; never return/log its tokens.
            const response=await fetch('https://api.backblazeb2.com/b2api/v4/b2_authorize_account',{
              headers:{Authorization:`Basic ${Buffer.from(`${config.accessKeyId}:${config.secretAccessKey}`).toString('base64')}`},
              redirect:'error',signal:AbortSignal.timeout(8000),
            });
            const result=await response.json() as {code?:string};
            if(result.code==='account_trouble') {
              code = 'STORAGE_ACCOUNT_RESTRICTED';
              message='Recording storage is unavailable because its account is restricted. The workspace owner must resolve the storage account alert before recording or playback can continue.';
            }
          } catch { /* Keep the safe access-denied message if diagnostics are unavailable. */ }
          this.deniedDiagnostic={at:Date.now(),message,code};
        }
      }
      throw new ServiceUnavailableException({ statusCode: 503, code, message });
    }
    finally { client.destroy(); }
  }

  egressUpload() {
    const config = b2Configuration();
    if (!config) throw new ServiceUnavailableException('Recording storage is not configured.');
    return new S3Upload({ bucket: config.bucket, endpoint: config.endpoint, region: config.region,
      accessKey: config.accessKeyId, secret: config.secretAccessKey, forcePathStyle: true });
  }

  async inspect(key: string) {
    const { client, config } = this.connection();
    try {
      const result = await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }), { abortSignal: AbortSignal.timeout(10000) });
      if (!result.ContentLength || !Number.isSafeInteger(result.ContentLength)) throw new Error('Empty recording');
      return { bytes: result.ContentLength, versionId: result.VersionId ?? null };
    } catch { throw new ServiceUnavailableException('The recording file could not be verified in storage. Please retry shortly.'); }
    finally { client.destroy(); }
  }

  async transcriptionUrl(key: string, versionId: string | null) {
    // Allow the provider's ten-minute request window plus download/queue time.
    // This URL stays server-side; browser playback links still expire in two minutes.
    return this.signedUrl(key, versionId, false, 900);
  }

  async signedUrl(key: string, versionId: string | null, download: boolean, expiresIn: 120 | 900 = 120) {
    await this.assertPrivate();
    const { client, config } = this.connection();
    try {
      const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: config.bucket, Key: key,
        VersionId: versionId ?? undefined, ResponseContentType: 'video/mp4',
        ResponseContentDisposition: `${download ? 'attachment' : 'inline'}; filename="meetivox-recording.mp4"`,
        ResponseCacheControl: 'private, no-store' }), { expiresIn });
      return { url, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() };
    } finally { client.destroy(); }
  }

  async remove(key: string) {
    const { client, config } = this.connection();
    // B2 is versioned: a bare DeleteObject only hides data. Remove every version
    // of this exact random key, never neighbouring recordings with the same prefix.
    try {
      let keyMarker: string | undefined;
      let versionMarker: string | undefined;
      do {
        const page = await client.send(new ListObjectVersionsCommand({ Bucket: config.bucket, Prefix: key,
          KeyMarker: keyMarker, VersionIdMarker: versionMarker }), { abortSignal: AbortSignal.timeout(10000) });
        for (const object of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]) {
          if (object.Key !== key || !object.VersionId) continue;
          await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key, VersionId: object.VersionId }), { abortSignal: AbortSignal.timeout(10000) });
        }
        keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
        versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
      } while (keyMarker);
    } catch { throw new ServiceUnavailableException('The recording could not be deleted. Ask the workspace owner to check storage delete permissions or retention settings, then retry.'); }
    finally { client.destroy(); }
  }
}
