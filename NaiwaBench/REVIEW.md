## GitHub 登录人工核查站

使用 Node.js 24，在本目录运行 `node server.mjs`，浏览器打开 http://127.0.0.1:8791 。第一次由管理员选择“首次配置 GitHub 登录”，在自己的 GitHub 账号确认创建 GitHub App，再授权登录。默认管理员 GitHub 数字 ID 为 183108765，其他部署者启动前设置 OWNER_ID。授权只取 GitHub 用户 ID 和用户名。会话有效期一天。私有目录仅允许服务账号访问。

服务端读取本目录 refs/ 下的原片。公开分支省略了原片，部署者从本地基准包复制 refs，按 tasks.json 核对校验值。管理员在站外完成三维和代码检查后上传匿名候选 MP4，每个文件不超过 50 MB。评审员每个作品仅提交一次。管理账号不参与打分。每份有具体依据且获采纳的记录累计 10 分，30 分成为动作侦探，90 分成为首席观察员。积分表示贡献，不能兑换现金。评审者姓名不展示给复核队列，贡献榜展示获采纳用户的 GitHub 名称。

生产部署需要可运行 Node 的服务器、持久化 private/ 目录和 HTTPS 反向代理。设置 BASE_URL 为无末尾斜线的 HTTPS 站点地址，代理保留原始 Host。设置 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET，回调地址为 BASE_URL 加 /callback。建议在入口限制上传体积和请求速率。禁止对外提供项目目录静态服务。GitHub Pages 仅能提供静态页面，不能运行这个后端。

index.html 为原有离线打分工具，不接入线上积分。服务端入口为 review.html，仅通过服务根路径访问。
