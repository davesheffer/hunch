.PHONY: test sample

test:
	python3 -m pytest

sample:
	python3 -m meterjob clean samples/april.csv /tmp/april-clean.csv
	python3 -m meterjob daily /tmp/april-clean.csv --out /tmp/reports
