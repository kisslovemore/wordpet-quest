#!/bin/sh
# 更新静态文件后跑一次：修权限 + 让 nginx 热加载
# 用法：sh deploy/update.sh
set -e
cd "$(dirname "$0")"
chmod -R a+rX ../web
docker exec wordpet-web nginx -s reload 2>/dev/null || docker restart wordpet-web
echo "done: http://$(hostname -I 2>/dev/null | awk '{print $1}'):16666"
