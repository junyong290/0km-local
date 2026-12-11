@echo off
cd /d "%~dp0"
echo Start a public Cloudflare invitation tunnel for up to six hours.
echo People with a ticket link can view flight details, sign up and join.
echo The URL changes each time. Update Kakao domains and resend invitations.
choice /M "Publish this trial now"
if errorlevel 2 exit /b
echo Keep this window open. Check server\.runtime\studio\invite-tunnel.log for the HTTPS domain.
node scripts/invite-tunnel.mjs --publish-for-6h
pause
