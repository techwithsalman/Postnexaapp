# PostNexa — YouTube API Production Review: Official Demo Recording Script & Scene Guide

> **Target Platform:** Google Cloud Console / YouTube API Services Verification Team  
> **Production Application:** [https://app.postnexa.world](https://app.postnexa.world)  
> **Production Worker Version:** `427a93a4-f9d6-4540-b8c9-270eb7769dac`  
> **Authorized YouTube Channel:** `Post Nexa` (`UCXDBcnztMHaJOZIo7E9h74Q`)  
> **Verified Published Video:** [https://www.youtube.com/watch?v=aPfTqS5CKJ8](https://www.youtube.com/watch?v=aPfTqS5CKJ8)  
> **Language:** English (Clear, professional narration)  
> **Recommended Resolution:** 1920×1080 (1080p, 30fps or 60fps)  

---

## Required Recording Sequence & Verbatim Narration

### Scene 1: Introduction & Platform Overview (0:00 – 0:25)
- **On-Screen Action:**
  - Start with the browser open to `https://app.postnexa.world/dashboard` (logged into PostNexa).
  - Show the clean production dashboard interface with navigation tabs (Dashboard, Accounts, Create Post, Scheduled, Published, Analytics).
- **Spoken Narration (Verbatim):**
  > *"Hello, this is a demonstration of PostNexa for the Google Trust and Safety and YouTube API verification team. PostNexa is an enterprise-grade social media management and automation platform that allows creators, brands, and marketing teams to connect their official social accounts and create, schedule, and publish video content directly from a single unified application."*

---

### Scene 2: Navigating to Connected Accounts (0:25 – 0:50)
- **On-Screen Action:**
  - In the left sidebar, click on **Accounts** (`https://app.postnexa.world/accounts`).
  - Scroll smoothly to show the supported platforms and focus on the **YouTube Shorts & Videos** card.
  - Highlight the features listed on the card: *Shorts*, *Long Videos*, *Direct Upload*.
- **Spoken Narration (Verbatim):**
  > *"Here on the Connected Accounts dashboard, users can connect their official social accounts. We have our YouTube integration, which allows users to connect their YouTube channels to publish video content and YouTube Shorts directly from PostNexa. We will now initiate the connection flow to authorize our YouTube channel."*

---

### Scene 3: Google OAuth Consent Screen & Permissions (CRITICAL) (0:50 – 2:05)
- **On-Screen Action:**
  - Click the **Connect** button on the YouTube card.
  - A popup or new window opens navigating to `https://app.postnexa.world/api/oauth/youtube/connect`.
  - Pause on Google's OAuth consent screen:
    - **Crucial:** Ensure the browser address bar is clearly visible, showing:
      `accounts.google.com/o/oauth2/v2/auth?client_id=1060685746552-3ko77k90n51nu0g7o9mnvcr1solrm15k.apps.googleusercontent.com...`
    - Clearly show the application name **PostNexa**.
    - **CRITICAL STEP:** Click the downward arrow or expand icon next to each requested permission to fully show the detailed scope explanations on-screen.
    - Show `youtube.upload`: *"Manage your YouTube videos"*.
    - Show `youtube.readonly`: *"View your YouTube account"*.
    - Select your Google account and click **Continue** / **Allow**.
- **Spoken Narration (Verbatim):**
  > *"Upon clicking Connect, we are redirected to the official Google OAuth 2.0 authorization screen. You can clearly see our Google Client ID in the address bar, matching our PostNexa project in the Google Cloud Console.*
  > 
  > *Now, we expand the requested permissions section to review the exact scopes requested:*
  > 
  > *First, we request 'youtube.upload' — 'Manage your YouTube videos'. This permission is required so our application can upload, resume, and publish video files directly to the user's YouTube channel when they schedule or publish posts from PostNexa.*
  > 
  > *Second, we request 'youtube.readonly' — 'View your YouTube account'. This scope is required to retrieve the user's channel identity, such as channel name, ID, and profile picture to display on their dashboard, as well as to check the processing status of newly uploaded videos.*
  > 
  > *We will now grant consent and allow PostNexa to connect to the channel."*

---

### Scene 4: Connected YouTube Channel Verification (2:05 – 2:30)
- **On-Screen Action:**
  - Once Google redirects back, show the **Connected Accounts** page refresh.
  - Point to the active YouTube account card showing:
    - Channel Name: **Post Nexa**
    - Channel ID: `UCXDBcnztMHaJOZIo7E9h74Q`
    - Status: **CONNECTED** (Green badge)
- **Spoken Narration (Verbatim):**
  > *"The OAuth callback has completed securely. Our YouTube channel, 'Post Nexa', is now successfully connected and displayed with an active 'CONNECTED' status, along with its channel title and identity."*

---

### Scene 5: Create and Publish a Real Video (2:30 – 3:45)
- **On-Screen Action:**
  - Click on **Create Post** in the sidebar (`https://app.postnexa.world/create-post`).
  - Under "Select Social Accounts", select the connected **YouTube (Post Nexa)** account.
  - Upload the sample demonstration video file (`docs/google-youtube-api-review/demo-sample-video.mp4`).
  - Enter the Title: `PostNexa YouTube API Integration Demo`.
  - Enter Description: `Demonstrating real video publishing via PostNexa using YouTube API Services v3. #postnexa #apiintegration`.
  - Set Visibility to **Unlisted** (recommended for API review).
  - Click the **Post Now** button.
  - Show the real upload progress indicator.
  - Show the successful publishing toast/confirmation dialog.
- **Spoken Narration (Verbatim):**
  > *"Now, we navigate to Create Post to demonstrate the video publishing functionality. We select our connected YouTube account, upload our demonstration video, provide a title — 'PostNexa YouTube API Integration Demo' — and add a description.*
  > 
  > *We set the visibility to Unlisted, and click 'Post Now'. PostNexa streams the video chunks using the YouTube Resumable Upload API. As you can see, the publishing progress completes and the post is successfully published to YouTube."*

---

### Scene 6: YouTube Studio & Live Video Verification (3:45 – 4:30)
- **On-Screen Action:**
  - Open a new tab and navigate to **YouTube Studio** (`https://studio.youtube.com`) for the **Post Nexa** channel.
  - Go to the **Content** tab.
  - Highlight the newly published video:
    - Verify Title: `PostNexa YouTube API Integration Demo`
    - Verify Visibility: `Unlisted`
    - Verify Upload Date/Time: Just now
  - Click on the video's YouTube watch link (or open `https://www.youtube.com/watch?v=aPfTqS5CKJ8`).
  - Show the video playing on YouTube, confirming that the upload was genuinely executed and processed by YouTube's servers.
- **Spoken Narration (Verbatim):**
  > *"To verify that the video was genuinely uploaded, we navigate to YouTube Studio for the Post Nexa channel. Under the Content tab, you can see the video 'PostNexa YouTube API Integration Demo' listed with Unlisted visibility and processed status.*
  > 
  > *Opening the video directly on YouTube confirms that it is live, streaming, and fully accessible."*

---

### Scene 7: Scope-to-Feature Mapping Summary & Conclusion (4:30 – 5:00)
- **On-Screen Action:**
  - Return to the PostNexa dashboard or show the summary slide/page.
- **Spoken Narration (Verbatim):**
  > *"To summarize the scope mapping for the review team:*
  > - *'youtube.upload' is strictly utilized for the video upload pipeline to publish videos and Shorts that users schedule or post through PostNexa.*
  > - *'youtube.readonly' is strictly utilized to retrieve channel metadata for account management and to monitor video encoding status.*
  > 
  > *All user credentials and OAuth refresh tokens are encrypted at rest using AES-256-CBC, and users can disconnect their channel at any time to immediately revoke access.*
  > 
  > *Thank you for reviewing PostNexa's YouTube API integration."*

---

## Checklist for Review Video Submission

| # | Checkpoint | Status |
| :-: | :--- | :-: |
| 1 | Production URL visible in browser address bar (`https://app.postnexa.world`) | Verified |
| 2 | Google Client ID clearly readable in OAuth consent screen address bar | Required |
| 3 | Both scopes fully expanded on the consent screen (`youtube.upload`, `youtube.readonly`) | Required |
| 4 | Connected channel displayed in PostNexa Connected Accounts with `CONNECTED` status | Verified |
| 5 | Video uploaded with title, description, and unlisted visibility | Verified |
| 6 | Real publishing executed via `Post Now` and progress shown | Verified |
| 7 | Uploaded video verified in YouTube Studio and on YouTube watch page | Verified |
| 8 | Spoken narration in English clearly explaining scope-to-feature mapping | Required |
| 9 | No passwords, client secrets, API keys, or unrelated browser tabs visible | Required |
