-- STCHedu.ai: toza baza (faqat sozlamalar). Admin parolini «npm run admin -- YangiParol» bilan bering.
DELETE FROM docs;
DELETE FROM creds;
DELETE FROM sessions;
DELETE FROM usage;
DELETE FROM blobs;
INSERT INTO docs (col,id,data,u,del,sid,grade,subj,tid,role) VALUES ('settings','site','{"id":"site","showDemo":false,"u":1797232674396}',1797232674396,0,'site',NULL,NULL,NULL,NULL);
