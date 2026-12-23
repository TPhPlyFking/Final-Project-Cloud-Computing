A="authorization: Bearer header.userA.sig"; J="content-type: application/json"; U=localhost:8787
echo "--- me"; curl -s $U/api/me -H "$A"
echo; echo "--- create"; R=$(curl -s -X POST $U/api/documents -H "$A" -H "$J" -d '{"title":"ghi chu.txt","file_type":"txt"}'); echo $R
ID=$(echo $R | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).document.id))')
echo "--- pages (offline: no AI binding)"; curl -s -X POST $U/api/documents/$ID/pages -H "$A" -H "$J" -d '{"pages":[{"page":1,"text":"Điện toán đám mây."}]}'
echo; echo "--- list A"; curl -s $U/api/documents -H "$A"
echo; echo "--- list B"; curl -s $U/api/documents -H "authorization: Bearer header.userB.sig"
echo; echo "--- B deletes A doc"; curl -s -X DELETE $U/api/documents/$ID -H "authorization: Bearer header.userB.sig"
echo; echo "--- bad batch"; curl -s -X POST $U/api/documents/$ID/pages -H "$A" -H "$J" -d '{"pages":[{"page":0,"text":"x"}]}'
echo; echo "--- delete"; curl -s -X DELETE $U/api/documents/$ID -H "$A"
echo
