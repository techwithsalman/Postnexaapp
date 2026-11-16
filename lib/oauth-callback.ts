import { NextResponse } from 'next/server';
import { getBaseUrl } from './url';

export function createOAuthCallbackResponse(
  platform: string,
  success: boolean,
  errorToken?: string,
  baseUrl?: string,
  errorDesc?: string
) {
  const effectiveBaseUrl = (baseUrl && !baseUrl.includes('app.techwithsalman.online')) 
    ? baseUrl 
    : getBaseUrl();
  
  let targetOrigin = '*';
  try {
    targetOrigin = new URL(effectiveBaseUrl).origin;
  } catch {}

  const platLower = platform.toLowerCase();
  const descParam = errorDesc ? `&${platLower}_error_desc=${encodeURIComponent(errorDesc)}` : '';

  const fallbackUrl = success
    ? `${effectiveBaseUrl}/accounts?connected=${platLower}&${platLower}_connected=1`
    : (platLower === 'tiktok'
        ? `${effectiveBaseUrl}/accounts?tiktok_error=${encodeURIComponent(errorToken || 'tiktok_oauth_failed')}${descParam}`
        : (platLower === 'youtube'
            ? `${effectiveBaseUrl}/accounts?youtube_error=${encodeURIComponent(errorToken || 'youtube_oauth_failed')}${descParam}`
            : `${effectiveBaseUrl}/accounts?meta_error=${encodeURIComponent(errorToken || 'oauth_failed')}${descParam}`));

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${success ? 'Connection Successful' : 'Connection Failed'}</title>
    </head>
    <body style="font-family: system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background-color: #0e0e12; color: white;">
      <h2 style="margin-bottom: 1rem;">${success ? 'Account Connected Successfully' : 'Connection Failed'}</h2>
      <p style="color: #a1a1aa;">You can safely close this window.</p>
      <script>
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(
              { 
                type: '${success ? 'SOCIAL_ACCOUNT_CONNECTED' : 'SOCIAL_ACCOUNT_ERROR'}', 
                platform: '${platform}',
                ${!success ? `error: '${errorToken}',` : ''}
                ${!success && errorDesc ? `errorDescription: ${JSON.stringify(errorDesc)},` : ''}
              }, 
              '${targetOrigin}'
            );
            window.close();
          } else {
            window.location.href = '${fallbackUrl}';
          }
        } catch (e) {
          window.location.href = '${fallbackUrl}';
        }
      </script>
    </body>
    </html>
  `;

  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html',
      'Location': fallbackUrl,
    }
  });
}
