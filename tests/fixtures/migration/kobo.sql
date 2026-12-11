CREATE TABLE Bookmark (VolumeID TEXT, Text TEXT, Annotation TEXT, DateCreated TEXT, ChapterProgress REAL);
CREATE TABLE content (ContentID TEXT, Title TEXT, Attribution TEXT);
INSERT INTO content VALUES ('sample.epub','The Book','Somebody');
INSERT INTO Bookmark VALUES ('sample.epub','Excerpt','Comment','2024-05-01',0.25);
