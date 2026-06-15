
#!/bin/bash

repo="your-repo"   # 修改成你的仓库
cd $repo

# 设置时区（很重要）
export TZ=Asia/Tokyo

start_date="2026-02-02"

pattern=(
"11111"
"10000"
"11110"
"10001"
"10001"
"10001"
"11110"
)

for row in "${!pattern[@]}"; do
  line=${pattern[$row]}
  for col in $(seq 0 4); do
    if [ "${line:$col:1}" == "1" ]; then
      
      # 计算日期（按列推进 week）
      offset=$((col*7 + row))
      date=$(date -d "$start_date +$offset days" +"%Y-%m-%d")

      # 每个点多 commit 几次让颜色更深
      for i in {1..6}; do
        GIT_AUTHOR_DATE="$date 12:00:00" \
        GIT_COMMITTER_DATE="$date 12:00:00" \
        git commit --allow-empty -m "draw 6 $date"
      done

    fi
  done
done

git push
