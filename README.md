1. 安装 Node.js
2. 下载项目或 git clone
3. 双击 start-xiaozhi-image-studio.bat
4. 打开 http://127.0.0.1:4173
5. 在 API 配置中填入自己的 Base URL、API Key 和模型

6. 启动服务
两种方式任选其一：

- 终端运行：`node server.js`
- 直接双击脚本：`start-xiaozhi-image-studio.bat`

7. 打开浏览器访问本地地址即可使用

## API 配置说明

1. 在项目根目录新建 `.env` 文件
2. 填入你的密钥和中转代理地址，示例：
OPENAI_API_KEY=sk-你的OpenAI密钥
OPENAI_BASE_URL=https://你的中转域名/v1
