# Create backend/.env file

## Steps:

1. **Create a file named `.env`** in the `backend` folder (not `.env.txt`)

2. **Copy this content into the file:**

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/taio-app
JWT_SECRET=ada74e6fca4ddf5263c3dde2b3d1b3b0090a308daa99bb7a4f0937105da1a89d
JWT_EXPIRE=7d
PAYMENT_MODE=fake
FRONTEND_URL=http://localhost:3000
MAX_FILE_SIZE=5242880
UPLOAD_PATH=./uploads
```

3. **Save the file**

4. **Restart your backend server:**
   - Stop it (Ctrl+C)
   - Start again: `npm run dev`

## Important:
- File must be named exactly `.env` (not `.env.txt` or `env.txt`)
- No spaces around the `=` sign
- After creating/updating .env, you MUST restart the server

Note:
- Using `127.0.0.1` instead of `localhost` for `MONGODB_URI` avoids Windows host resolution issues and is more reliable for local MongoDB.

## To verify it worked:
After restarting, your backend terminal should show:
- ✅ MongoDB Connected
- Server running on port 5000
- NO warnings about JWT_SECRET


