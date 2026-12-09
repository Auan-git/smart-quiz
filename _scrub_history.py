# 历史脱敏：递归替换文件中的 API Key（git filter-branch --tree-filter 调用）
import os
KEY = b'tp-c2bllxvqz6sxnk2tz5rwglh9su85olqrrtvqbrpgd3ic5lk0'
REP = b'tp-REDACTED-REPLACE-WITH-YOUR-OWN-KEY'
for root, dirs, files in os.walk('.'):
    dirs[:] = [d for d in dirs if d != '.git']
    for fn in files:
        p = os.path.join(root, fn)
        try:
            with open(p, 'rb') as f:
                data = f.read()
            if KEY in data:
                with open(p, 'wb') as f:
                    f.write(data.replace(KEY, REP))
        except Exception:
            pass
